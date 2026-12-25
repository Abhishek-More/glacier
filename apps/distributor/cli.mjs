import postgres from 'postgres';
import { accounts, draftFile } from './posts.mjs';

async function main(sql) {
  const [command, file, title, caption, ...channelIds] = process.argv.slice(2);
  if (command === 'channels') return accounts(sql);
  if (command !== 'draft' || !file?.toLowerCase().endsWith('.mp4') || !title?.trim() ||
      title.length > 100 || !caption?.trim() || !channelIds.length || channelIds.some(id => !id.trim()) ||
      new Set(channelIds).size !== channelIds.length) {
    throw new Error('Usage: pnpm draft video.mp4 "Title" "Caption" channelId [channelId ...]');
  }
  return draftFile(sql, file, title, caption, channelIds);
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
