import { realpath } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { draftFile, draftVideo, integrations } from './postiz.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const repo = (path) => fileURLToPath(new URL(`../../${path}`, import.meta.url));

// Video id when `file` resolves to apps/generator/out/<uuid>/video.mp4, else null.
async function generatedVideoId(file) {
  const out = await realpath(repo('apps/generator/out')).catch(() => null);
  const id = basename(dirname(file));
  return out && dirname(dirname(file)) === out && basename(file) === 'video.mp4' && UUID.test(id) ? id : null;
}

function database() {
  if (!process.env.DATABASE_URL) process.loadEnvFile(repo('.env'));
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL in the repo-root .env');
  return postgres(process.env.DATABASE_URL, { onnotice: () => {} });
}

async function main() {
  const [command, input, title, caption, ...channelIds] = process.argv.slice(2);
  if (command === 'channels') return integrations();
  if (command !== 'draft' || !input?.toLowerCase().endsWith('.mp4') || !title?.trim() ||
      title.length > 100 || !caption?.trim() || !channelIds.length || channelIds.some(id => !id.trim()) ||
      new Set(channelIds).size !== channelIds.length) {
    throw new Error('Usage: pnpm draft video.mp4 "Title" "Caption" channelId [channelId ...]');
  }

  const file = await realpath(input);
  const videoId = await generatedVideoId(file);
  if (!videoId) return draftFile(file, title, caption, channelIds);

  const sql = database();
  try {
    return await draftVideo(sql, videoId, file, title, caption, channelIds);
  } finally {
    await sql.end();
  }
}

try {
  console.log(JSON.stringify(await main(), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
