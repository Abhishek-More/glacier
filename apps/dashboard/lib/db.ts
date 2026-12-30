import 'server-only';
import { open, type Db } from '@glacier/database';
import postgres from 'postgres';

// ponytail: small pools per server instance; Neon's pooler absorbs the rest.
function connect(options: { max: number; prepare?: boolean }) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('Set DATABASE_URL');
  return open(postgres(url, { idle_timeout: 20, connect_timeout: 10, onnotice: () => {}, ...options }));
}

let system: Db | undefined, demo: Db | undefined;
/**
 * Sees every workspace, so only for work that belongs to none: the timer, signing in and app access. Everything a person
 * asks for goes through read() and write() in data.ts, which the database limits to their workspace.
 */
export const systemDb = () => system ??= connect({ max: 8 });

/**
 * For the demo schema. The same query has other column types there, and Postgres refuses to run a statement prepared for one
 * against the other, so nothing here is prepared.
 */
export const demoDb = () => demo ??= connect({ max: 5, prepare: false });
