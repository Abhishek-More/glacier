import type { Block } from '@glacier/claude';
import type { Meter } from '@glacier/generator/usage';

const model = 'gpt-6.3-astra';
type Source = { url?: string };
type Output = {
  type: string; status: string; action?: { sources?: Source[] };
  content?: { type: string; text?: string; annotations?: Source[] }[];
};

export function trusted({ url }: Source, domains: string[]) {
  const parsed = url && URL.parse(url);
  return parsed && parsed.protocol === 'https:' && !parsed.username && !parsed.password && !parsed.port &&
    domains.some(d => parsed.hostname === d || parsed.hostname.endsWith(`.${d}`));
}

export async function astra(instructions: string, input: string | Block[], schema: object, meter: Meter, domains?: string[]): Promise<unknown> {
  const content = typeof input === 'string' ? input : [{ role: 'user', content: input.map(block => block.type === 'text'
    ? { type: 'input_text', text: block.text }
    : { type: 'input_image', image_url: `data:image/jpeg;base64,${block.source.data}` }) }];
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(180_000),
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, instructions, input: content, store: false, reasoning: { effort: 'low' }, max_output_tokens: 4096,
      text: { format: { type: 'json_schema', name: 'video', strict: true, schema } },
      ...domains && {
        tools: [{ type: 'web_search', filters: { allowed_domains: domains } }], tool_choice: 'required',
        max_tool_calls: 3, include: ['web_search_call.action.sources'],
      },
    }),
  });
  if (!response.ok) {
    const error = (await response.json().catch(() => null))?.error;
    throw new Error(`Astra request failed (${response.status}, ${error?.code ?? 'unknown'}, ${error?.param ?? 'request'})`);
  }
  const { status, output, usage }: { status: string; output: Output[]; usage?: {
    input_tokens: number; output_tokens: number; input_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number };
  } } = await response.json();
  const searches = output.filter(item => item.type === 'web_search_call');
  if (usage) {
    const { input_tokens, output_tokens, input_tokens_details } = usage;
    const cached = input_tokens_details?.cached_tokens ?? 0;
    const writes = input_tokens_details?.cache_write_tokens ?? 0;
    // Standard short-context rates, USD per million tokens, plus $0.01 per web search.
    const equivalent_usd = ((input_tokens - cached - writes) * 8 + cached * .4 + writes * 10 + output_tokens * 40) / 1e6 + searches.length * .01;
    meter({ provider: 'openai', model, input_tokens, output_tokens, cached_tokens: cached, equivalent_usd });
  }
  const answer = output.findLast(item => item.type === 'message')?.content?.find(c => c.type === 'output_text');
  if (status !== 'completed' || !answer?.text) throw new Error(`Astra returned no completed answer (${status})`);
  if (domains && !searches.some(s => s.status === 'completed' &&
    (s.action?.sources?.some(source => trusted(source, domains)) || answer.annotations?.some(source => trusted(source, domains))))) {
    throw new Error('Astra found no trusted source for this topic');
  }
  return JSON.parse(answer.text);
}
