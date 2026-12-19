import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';
import postgres from 'postgres';
import { Script } from './script.ts';

const [tipSlug, scriptPath] = process.argv.slice(2);
if (!tipSlug || !scriptPath) throw new Error('Usage: pnpm gen <tip-slug> <script.json>');
if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL in the repo-root .env');

const script = Script.parse(JSON.parse(await readFile(scriptPath, 'utf8')));
const root = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const sql = postgres(process.env.DATABASE_URL, { onnotice: () => {} });

try {
  const [tip] = await sql<{ id: string; voice: string }[]>`
    select t.id, n.voice from tips t join niches n on n.id = t.niche_id
    where t.slug = ${tipSlug} and t.status = 'approved' and n.status = 'active'`;
  if (!tip) throw new Error(`No approved tip "${tipSlug}" in an active niche`);

  const [{ id }] = await sql<{ id: string }[]>`insert into videos (tip_id, status) values (${tip.id}, 'generating') returning id`;
  const dir = root(`out/${id}`);
  try {
    await mkdir(dir, { recursive: true });
    const scriptFile = join(dir, 'script.json');
    await writeFile(scriptFile, JSON.stringify(script, null, 2));

    console.log('voice: Kokoro', tip.voice);
    execFileSync('uv', ['run', '--quiet', '--project', root('voice'), 'python', root('voice/tts.py'), scriptFile, dir, tip.voice], { stdio: ['ignore', 'inherit', 'inherit'] });
    const { duration, words } = JSON.parse(await readFile(join(dir, 'words.json'), 'utf8'));

    console.log('render: Remotion');
    const inputProps = { hook: script.hook, duration: duration + 0.5, words };
    const serveUrl = await bundle({ entryPoint: root('remotion/index.ts'), publicDir: dir });
    const composition = await selectComposition({ serveUrl, id: 'Short', inputProps });
    const video = join(dir, 'video.mp4');
    await renderMedia({ composition, serveUrl, inputProps, codec: 'h264', outputLocation: video, chromiumOptions: { gl: 'angle' } });

    await writeFile(join(dir, 'meta.json'), JSON.stringify({ videoId: id, tip: tipSlug, title: script.title, caption: script.caption, video }, null, 2));
    await sql`update videos set status = 'rendered', artifact_dir = ${dir}, updated_at = now() where id = ${id}`;
    console.log(`\n${video}\nDraft it: cd apps/distributor && pnpm draft ${video} ${JSON.stringify(script.title)} ${JSON.stringify(script.caption)} <channelId ...>`);
  } catch (error) {
    await sql`update videos set status = 'failed', error = ${String(error)}, updated_at = now() where id = ${id}`;
    throw error;
  }
} finally {
  await sql.end();
}
