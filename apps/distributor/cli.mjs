import { realpath } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { accounts, draftFile, draftVideo } from './posts.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Video id when `file` resolves to apps/generator/out/<uuid>/video.mp4, else null.
async function generatedVideoId(file) {
  const out = await realpath(fileURLToPath(new URL('../generator/out', import.meta.url))).catch(() => null);
  const id = basename(dirname(file));
  return out && dirname(dirname(file)) === out && basename(file) === 'video.mp4' && UUID.test(id) ? id : null;
}

async function main(sql) {
  const [command, input, title, caption, ...channelIds] = process.argv.slice(2);
  if (command === 'channels') return accounts(sql);
  if (command !== 'draft' || !input?.toLowerCase().endsWith('.mp4') || !title?.trim() ||
      title.length > 100 || !caption?.trim() || !channelIds.length || channelIds.some(id => !id.trim()) ||
      new Set(channelIds).size !== channelIds.length) {
    throw new Error('Usage: pnpm draft video.mp4 "Title" "Caption" channelId [channelId ...]');
  }

  const file = await realpath(input);
  const videoId = await generatedVideoId(file);
  if (!videoId) return draftFile(sql, file, title, caption, channelIds);
  return draftVideo(sql, videoId, file, title, caption, channelIds);
}

if (!process.env.DATABASE_URL) {
  console.error('Set DATABASE_URL in the repo-root .env');
  process.exit(1);
}
// Connects on the first query, so a usage error never touches the database.
const sql = postgres(process.env.DATABASE_URL, { onnotice: () => {} });
try {
  console.log(JSON.stringify(await main(sql), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await sql.end();
}
