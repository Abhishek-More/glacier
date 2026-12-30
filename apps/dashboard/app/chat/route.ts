import { and, desc, eq, inArray, isNotNull, reason, refusal, sql } from '@glacier/database';
import { chats, manual_uploads } from '@glacier/database/schema';
import { after } from 'next/server';
import { z } from 'zod';
import { answer, nameChat } from '../../lib/assistant';
import { DECISION_COLUMNS } from '../../lib/assistant-changes';
import { MAX_MENTIONS, MAX_MESSAGE, MAX_VIDEOS, type Decision, type Event, type Message } from '../../lib/chat';
import { read, write, writer } from '../../lib/data';
import { isDemo } from '../../lib/session';
import { can, requireWrite } from '../../lib/studio';

// GET lists chats, or reads ?id. POST sends a message and streams the reply as JSON lines. PATCH stops a reply.
// Chats are private to the member who started them, and row security keeps them so. Viewers may chat, because every tool
// that changes something refuses them.
export const maxDuration = 300;

const fail = (status: number, error: string) => Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });
const Send = z.object({
  id: z.uuid(), text: z.string().trim().max(MAX_MESSAGE), keep: z.number().int().min(0),
  videos: z.array(z.object({ id: z.uuid(), name: z.string().min(1).max(255) })).max(MAX_VIDEOS),
  mentions: z.array(z.object({ kind: z.enum(['brand', 'channel', 'video']), id: z.string().min(1).max(100), name: z.string().min(1).max(500) })).max(MAX_MENTIONS).default([]),
}).refine(message => message.text || message.videos.length);
/** Characters of JSON. Well past any real reply, but the browser writes this one and the model reads it back, which costs money. */
const MAX_STOPPED = 200_000;
const Stop = z.object({ id: z.uuid(), reply: z.object({
  role: z.literal('assistant'), steps: z.array(z.string()), parts: z.array(z.looseObject({ type: z.enum(['text', 'posts', 'videos', 'comments', 'change']) })),
}).refine(reply => JSON.stringify(reply).length <= MAX_STOPPED).nullable() });

export async function GET(request: Request) {
  if (await isDemo()) return fail(401, 'Sign in to see your chats.');
  const id = new URL(request.url).searchParams.get('id');
  if (id === null) {
    const list = await read(async tx => tx.select({ id: chats.id, title: chats.title, updated_at: chats.updated_at }).from(chats).orderBy(desc(chats.updated_at)).limit(200));
    return Response.json(list, { headers: { 'Cache-Control': 'no-store' } });
  }
  if (!z.uuid().safeParse(id).success) return fail(404, 'This chat no longer exists.');
  const [chat] = await read(async tx => tx.select({
    title: chats.title, messages: chats.messages, running: sql<boolean | null>`${chats.run} is not null and ${chats.run_at} > now() - make_interval(secs => ${maxDuration})`,
  }).from(chats).where(eq(chats.id, id)));
  if (!chat) return fail(404, 'This chat no longer exists.');
  const changes = await read(tx => tx.execute<Decision & { id: string }>(sql`select id, ${sql.raw(DECISION_COLUMNS)} from chat_changes where chat_id = ${id}`));
  return Response.json({ ...chat, changes: Object.fromEntries(changes.map(({ id: change, ...decision }) => [change, decision])) }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  try { await requireWrite('viewer'); } catch (error) { return fail(403, reason(error)); }
  const parsed = Send.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(400, `Write a message of up to ${MAX_MESSAGE} characters.`);
  const { id, text, keep, videos, mentions } = parsed.data;
  if (videos.length && !await can('contributor')) return fail(403, 'Your role doesn’t allow attaching videos. Ask the owner of this workspace.');
  const save = await writer();
  const run = crypto.randomUUID();
  // The browser only names an upload; where its file is comes from the record made when it was stored.
  const stored = new Map(videos.length ? (await read(async tx => tx.select({ id: manual_uploads.id, path: manual_uploads.path }).from(manual_uploads).where(inArray(manual_uploads.id, videos.map(v => v.id)))))
    .map(u => [u.id, u.path]) : []);
  if (videos.some(v => !stored.has(v.id))) return fail(400, 'An attached video is no longer available. Attach it again.');
  const message: Message = { role: 'user', text, ...(videos.length && { videos: videos.map(v => ({ ...v, url: stored.get(v.id)! })) }), ...(mentions.length && { mentions }) };
  const topic = text || videos[0].name;
  // `keep` drops the messages an edit or a retry replaces.
  const chat = await save(async tx => (await tx.execute<{ messages: Message[] }>(sql`
    insert into chats (id, title, messages, run, run_at) values (${id}, ${topic.slice(0, 60)}, ${sql.param([message], chats.messages)}, ${run}, now())
    on conflict (id) do update set run = excluded.run, run_at = now(), updated_at = now(),
      messages = coalesce((select jsonb_agg(m order by n) from jsonb_array_elements(chats.messages) with ordinality e(m, n) where n <= ${keep}), '[]') || excluded.messages
    returning messages`))[0]).catch(error => {
    // The address names someone else's chat, which row security won't let this member continue.
    if (refusal(error)?.code === '42501') return null;
    throw error;
  });
  if (!chat) return fail(404, 'This chat no longer exists.');
  const { messages } = chat;

  const encoder = new TextEncoder();
  const stopped = new AbortController();
  const reader: { to: ReadableStreamDefaultController<Uint8Array> | null } = { to: null };
  const send = (event: Event) => reader.to?.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
  const body = new ReadableStream<Uint8Array>({
    start(controller) { reader.to = controller; },
    // The reader left. The reply still finishes and is saved, so it's there when they come back.
    cancel() { reader.to = null; },
  });

  async function work() {
    // Stopping, or sending again from another tab, takes the run away from this request.
    const watch = setInterval(async () => {
      const [row] = await save(async tx => tx.select({ id: chats.id }).from(chats).where(and(eq(chats.id, id), eq(chats.run, run)))).catch(() => [1]);
      if (!row) stopped.abort();
    }, 2000);
    const naming = messages.length > 1 ? null : nameChat(topic).then(async title => {
      await save(async tx => tx.update(chats).set({ title }).where(eq(chats.id, id)));
      send({ title });
    }).catch(console.error);
    try {
      const reply = await answer(id, messages, stopped.signal, AbortSignal.timeout((maxDuration - 20) * 1000), send);
      await save(async tx => tx.update(chats).set({ messages: sql`${chats.messages} || ${sql.param([reply], chats.messages)}`, run: null, updated_at: sql`now()` })
        .where(and(eq(chats.id, id), eq(chats.run, run))));
      send({ done: true });
      await naming;
    } catch (error) {
      console.error(error);
      send({ error: "The reply couldn't be saved. Try again." });
    } finally {
      clearInterval(watch);
      reader.to?.close();
      reader.to = null;
    }
  }
  after(work());
  return new Response(body, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' } });
}

export async function PATCH(request: Request) {
  try { await requireWrite('viewer'); } catch (error) { return fail(403, reason(error)); }
  const parsed = Stop.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(400, 'Reload the page and try again.');
  const { id, reply } = parsed.data;
  const stopped = [{ ...(reply ?? { role: 'assistant', steps: [], parts: [] }), stopped: true }];
  const { count } = await write(async tx => tx.update(chats).set({ run: null, updated_at: sql`now()`, messages: sql`${chats.messages} || ${sql.param(stopped, chats.messages)}` })
    .where(and(eq(chats.id, id), isNotNull(chats.run))));
  return Response.json({ stopped: count > 0 });
}
