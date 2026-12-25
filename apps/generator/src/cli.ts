import { readFile } from 'node:fs/promises';
import postgres from 'postgres';
import { renderVideo } from './render.ts';
import { Script } from './script.ts';

const [tipSlug, scriptPath] = process.argv.slice(2);
if (!tipSlug || !scriptPath) throw new Error('Usage: pnpm gen <tip-slug> <script.json>');
if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL in the repo-root .env');

const script = Script.parse(JSON.parse(await readFile(scriptPath, 'utf8')));
const sql = postgres(process.env.DATABASE_URL, { onnotice: () => {} });

try {
  await sql`insert into generator_health (singleton, last_seen) values (true, now()) on conflict (singleton) do update set last_seen = excluded.last_seen`;
  const [tip] = await sql<{ id: string; voice: string }[]>`
    select t.id, n.voice from tips t join niches n on n.id = t.niche_id join workspaces w on w.id = n.workspace_id and w.studio
    where n.slug = ${script.niche} and t.slug = ${tipSlug} and t.status = 'approved' and n.status = 'active'`;
  if (!tip) throw new Error(`No approved tip "${tipSlug}" in active niche "${script.niche}"`);

  const [{ id }] = await sql<{ id: string }[]>`
    insert into videos (tip_id, status, script, stage, stages)
    values (${tip.id}, 'generating', ${sql.json(script)}, 'Voiceover',
      jsonb_build_array(jsonb_build_object('name', 'Voiceover'::text, 'at', now()))) returning id`;
  try {
    const { file } = await renderVideo(sql, id, tipSlug, script, tip.voice);
    await sql`update videos set status = 'rendered', updated_at = now() where id = ${id} and status = 'generating'`;
    console.log(`\n${file}\nDraft it: cd apps/distributor && pnpm draft ${file} ${JSON.stringify(script.title)} ${JSON.stringify(script.caption)} <channelId ...>`);
  } catch (error) {
    // stage stays at the step that failed.
    await sql`update videos set status = 'failed', error = ${String(error)}, updated_at = now() where id = ${id} and status = 'generating'`;
    throw error;
  }
} finally {
  await sql.end();
}
