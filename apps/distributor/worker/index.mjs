import { open } from '@glacier/database';
import postgres from 'postgres';
import { worker } from './server.mjs';

const { PORT = '8080', CRON_SECRET, DATABASE_URL, TOKEN_KEY } = process.env;
if (!CRON_SECRET || !DATABASE_URL || !TOKEN_KEY) throw new Error('Set CRON_SECRET, DATABASE_URL and TOKEN_KEY on the worker.');
if (process.env.UPLOAD_DIRECTORY && !process.env.CLOUDFLARE_BUCKET_URL && !process.env.GLACIER_MEDIA_ORIGIN) {
  throw new Error('Set GLACIER_MEDIA_ORIGIN to the internal dashboard origin for local files.');
}
const client = postgres(DATABASE_URL, { max: 12, idle_timeout: 20, connect_timeout: 10, onnotice: () => {} });
const db = open(client);
const server = worker(() => db);
server.listen(Number(PORT), '0.0.0.0');
const stop = () => server.close(() => { void client.end({ timeout: 5 }); });
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
