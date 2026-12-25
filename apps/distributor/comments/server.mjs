import { createHmac, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import postgres from 'postgres';
import { importAccounts } from '../import-accounts.mjs';
import { alerts } from './alerts.mjs';
import { metaEvents } from './providers.mjs';
import { enqueue, worker } from './worker.mjs';

function required(name) {
  const value = process.env[name];
  if (!value?.trim()) throw new Error(`Set ${name} on the comments service`);
  return value;
}

// Account sign-ins live in the Glacier database, encrypted with TOKEN_KEY. Never store that key in the database.
const { TOKEN_KEY, OPENAI_API_KEY, POSTIZ_READER_URL } = process.env;
const enabled = !!(TOKEN_KEY && OPENAI_API_KEY);
// Copies the accounts connected in Postiz. Separate from the Glacier database, and gone once Postiz is.
const reader = POSTIZ_READER_URL && TOKEN_KEY && postgres(POSTIZ_READER_URL, {
  max: 1, idle_timeout: 20, connect_timeout: 10,
});
const secret = required('POSTIZ_WEBHOOK_SECRET');
if (!/^[a-zA-Z0-9_-]{32,}$/.test(secret)) throw new Error('Use a random URL-safe POSTIZ_WEBHOOK_SECRET of at least 32 characters');
// The public callback must be verifiable before any social account is connected.
if (process.env.FACEBOOK_APP_SECRET) required('META_VERIFY_TOKEN');
required('POSTIZ_API_KEY');
required('POSTIZ_URL');
const sql = postgres(required('DATABASE_URL'), { max: 3, idle_timeout: 20, connect_timeout: 10, onnotice: () => {} });
const run = worker(sql);

// Coalesce bursts and never overlap sweeps, including webhook notifications during a run.
let running = false, pending;
async function wake(reason) {
  if (!pending || reason === 'sweep' || pending === 'meta') pending = reason;
  if (running) return;
  running = true;
  while (pending) {
    const next = pending;
    pending = null;
    try { await run(next); } catch (err) {
      console.error(`Comment ${next} failed`, err.name, err.code ?? 'Check provider access and database migrations.');
    }
  }
  running = false;
}

function matches(input, expected) {
  if (!input || !expected) return false;
  const actual = Buffer.from(input), wanted = Buffer.from(expected);
  return actual.length === wanted.length && timingSafeEqual(actual, wanted);
}

const server = createServer(async (req, res) => {
  const reply = (code, text = '') => res.writeHead(code, { 'Content-Type': 'text/plain' }).end(text);
  const url = URL.parse(req.url, 'http://localhost');
  if (req.method === 'GET' && url?.pathname === '/health') return reply(200, enabled ? 'ok' : 'comments off');
  if (req.method === 'POST' && matches(url?.pathname, `/published/${secret}`)) {
    // The payload varies by Postiz version. Only trust a fresh read of the authenticated calendar.
    req.resume();
    if (!enabled) return reply(204);
    reply(202);
    void wake('publish');
    return;
  }
  if (url?.pathname !== '/meta' || !process.env.FACEBOOK_APP_SECRET) return reply(404);
  if (req.method === 'GET') {
    const query = url.searchParams;
    if (query.get('hub.mode') !== 'subscribe' || !matches(query.get('hub.verify_token'), process.env.META_VERIFY_TOKEN)) return reply(403);
    return reply(200, query.get('hub.challenge') ?? '');
  }
  if (req.method !== 'POST') return reply(405);
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 1_048_576) return reply(413);
      chunks.push(chunk);
    }
    const raw = Buffer.concat(chunks);
    const digest = createHmac('sha256', process.env.FACEBOOK_APP_SECRET).update(raw).digest('hex');
    if (!matches(req.headers['x-hub-signature-256'], `sha256=${digest}`)) return reply(403);
    if (!enabled) return reply(204);
    const events = metaEvents(JSON.parse(raw));
    await enqueue(sql, events);
    reply(200);
    if (events.length) void wake('meta');
  } catch (err) {
    reply(err instanceof SyntaxError ? 400 : 503);
  }
});

// Accounts first, so the sweep sees the latest sign-ins. A failed or slow import never holds back later sweeps.
let importing = false;
async function sweep() {
  if (reader && !importing) {
    importing = true;
    try {
      await importAccounts(sql, reader);
    } catch (err) {
      console.error('Account import failed', err.name, err.code ?? '');
    }
    importing = false;
  }
  if (enabled) void wake('sweep');
}

// Email alerts need no connected accounts, so they run even while comments are off.
let checking = false;
async function check() {
  if (checking) return;
  checking = true;
  try { await alerts(sql); } catch (err) { console.error('Alert check failed', err.message); }
  checking = false;
}

server.listen(Number(process.env.PORT || 3000), '0.0.0.0', () => {
  if (process.env.RESEND_API_KEY) {
    void check();
    // Each check spends two of Postiz's 30 hourly requests, shared with the dashboard and the sweeps below.
    setInterval(() => void check(), 30 * 60_000);
  }
  if (!enabled) console.info('Comments are off. Set both TOKEN_KEY and OPENAI_API_KEY to turn them on. Webhook verification is ready.');
  void sweep();
  setInterval(() => void sweep(), 15 * 60_000);
});
