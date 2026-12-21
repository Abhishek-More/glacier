import { execFile, type ExecFileException } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export type Block = { type: 'text'; text: string } | {
  type: 'image'; source: { type: 'base64'; media_type: 'image/jpeg'; data: string };
};
type Event = {
  type?: unknown; subtype?: unknown; is_error?: unknown; result?: unknown; api_error_status?: unknown; structured_output?: unknown;
  total_cost_usd?: unknown; modelUsage?: unknown;
};
/** Input counts every prompt token (cache reads and writes included); equivalent_usd is Claude Code's API-price estimate, not a bill. */
export type Usage = {
  provider: 'claude'; model: string | null; input_tokens: number | null; cached_tokens: number | null; output_tokens: number | null;
  equivalent_usd: number | null;
};
export type Meter = (usage: Usage) => void;

const count = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : null;

// modelUsage holds the whole invocation per model; the top-level usage may only cover the last request.
function usage(result: Event): Usage {
  const models = Object.entries(typeof result.modelUsage === 'object' && result.modelUsage ? result.modelUsage as Record<string, Record<string, unknown>> : {});
  const sum = (...keys: string[]) => models.length ? models.reduce((total, [, model]) => total + keys.reduce((n, key) => n + (count(model?.[key]) ?? 0), 0), 0) : null;
  return {
    provider: 'claude', model: models.map(([name]) => name).join(',') || null,
    input_tokens: sum('inputTokens', 'cacheReadInputTokens', 'cacheCreationInputTokens'), cached_tokens: sum('cacheReadInputTokens'),
    output_tokens: sum('outputTokens'), equivalent_usd: count(result.total_cost_usd),
  };
}

// The dashboard is public. Every thrown message is a fixed string: never CLI output, prompts, stderr or tokens.
const LOGIN = 'Claude Code is not logged in with a claude.ai subscription. Run `claude auth login`.';
// Only what the CLI needs to find itself and its login: no API keys, other providers or CLAUDE_* overrides.
const env = Object.fromEntries(['HOME', 'PATH', 'TMPDIR'].flatMap((key) => process.env[key] ? [[key, process.env[key]]] : []));

function processFailure(error: ExecFileException): string | undefined {
  if (error.code === 'ENOENT') return 'Claude Code CLI not found on PATH. Install it with `npm i -g @anthropic-ai/claude-code`.';
  if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return 'Claude Code output exceeded the buffer limit';
  if (error.killed) return 'Claude Code timed out';
  return undefined; // Plain non-zero exit: the result event on stdout says why.
}

// Runs from an empty temp directory so no project CLAUDE.md, settings or MCP config is picked up.
// `ok` is a clean zero exit; stdout of a failed run is only ever used to classify the error.
type Run = { ok: boolean; stdout: string; failure?: string | undefined };
async function claude(args: string[], timeout: number, input = ''): Promise<Run> {
  const cwd = await mkdtemp(join(tmpdir(), 'glacier-claude-'));
  try {
    const { promise, resolve } = Promise.withResolvers<Run>();
    const child = execFile('claude', args, { cwd, env, timeout, maxBuffer: 64 << 20, encoding: 'utf8', windowsHide: true }, (error, stdout) => {
      resolve({ ok: !error, stdout, failure: error ? processFailure(error) : undefined });
    });
    child.stdin?.on('error', () => {}); // EPIPE when the CLI exits early; the exit callback reports the failure.
    child.stdin?.end(input);
    return await promise;
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

export async function requireClaudeLogin(): Promise<void> {
  const { ok, stdout, failure } = await claude(['auth', 'status', '--json'], 30_000);
  if (failure) throw new Error(failure);
  if (!ok) throw new Error(LOGIN);
  let status: { loggedIn?: unknown; authMethod?: unknown } | null = null;
  try { status = JSON.parse(stdout); } catch { /* Unparseable status counts as logged out. */ }
  if (status?.loggedIn !== true || status.authMethod !== 'claude.ai') throw new Error(LOGIN);
}

/** `meter` gets one report per CLI run that produced a result event, failed runs included. */
export async function complete(system: string, content: string | Block[], schema: object, meter?: Meter): Promise<unknown> {
  await requireClaudeLogin();
  const { ok, stdout, failure } = await claude([
    '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
    '--json-schema', JSON.stringify(schema), '--model', 'sonnet', '--max-turns', '4',
    '--system-prompt', `${system}\nSubmit your answer using the StructuredOutput tool. Do not write JSON in a text response.`,
    '--setting-sources', '', '--strict-mcp-config', '--tools', '', '--permission-mode', 'dontAsk',
    '--disable-slash-commands', '--no-session-persistence',
  ], 300_000, `${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`);
  if (failure) throw new Error(failure);
  // Only the final result event matters; skip parsing every other stream line.
  const line = stdout.split('\n').findLast((candidate) => candidate.includes('"type":"result"'));
  let result: Event | null = null;
  try { result = line ? JSON.parse(line) : null; } catch { /* Treated as a missing result below. */ }
  if (typeof result !== 'object' || result === null || result.type !== 'result') throw new Error(ok ? 'Claude Code ended without a result' : 'Claude Code exited with an error');
  meter?.(usage(result));
  if (ok && result.subtype === 'success' && result.is_error === false && result.structured_output != null) return result.structured_output;
  const failed = !ok || result.is_error === true;
  const text = typeof result.result === 'string' ? result.result : '';
  if (result.api_error_status === 429 || (failed && /limit/i.test(text))) throw new Error('Claude subscription usage limit reached. Retry after it resets.');
  if (result.api_error_status === 401 || (failed && /log ?in|auth|api key/i.test(text))) throw new Error(LOGIN);
  if (result.subtype === 'error_max_turns') throw new Error('Claude Code hit its turn limit before returning structured output');
  throw new Error('Claude Code did not return schema-valid structured output');
}
