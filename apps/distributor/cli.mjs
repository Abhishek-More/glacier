import { open, reason } from '@glacier/database';
import postgres from 'postgres';
import { channels, draftFile } from './posts.mjs';

async function main(db) {
  const [command, file, title, caption, ...channelIds] = process.argv.slice(2);
  if (command === 'channels') return channels(db);
  if (command !== 'draft' || !file?.toLowerCase().endsWith('.mp4') || !title?.trim() ||
      title.length > 100 || !caption?.trim() || !channelIds.length || channelIds.some(id => !id.trim()) ||
      new Set(channelIds).size !== channelIds.length) {
    throw new Error('Usage: pnpm draft video.mp4 "Title" "Caption" channelId [channelId ...]');
  }
  return draftFile(db, file, title, caption, channelIds);
}

if (!process.env.DATABASE_URL) {
  console.error('Set DATABASE_URL in the repo-root .env');
  process.exit(1);
}
// Connects on the first query, so a usage error never touches the database.
const client = postgres(process.env.DATABASE_URL, { onnotice: () => {} });
try {
  console.log(JSON.stringify(await main(open(client)), null, 2));
} catch (error) {
  console.error(reason(error));
  process.exitCode = 1;
} finally {
  await client.end();
}
