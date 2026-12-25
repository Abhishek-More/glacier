import { readdir, readFile } from 'node:fs/promises';
import postgres from 'postgres';

const url = process.env.DATABASE_URL_UNPOOLED;
if (!url) throw new Error('Set DATABASE_URL_UNPOOLED in the repo-root .env');

const sql = postgres(url, { onnotice: () => {} });
const dir = new URL('../db/', import.meta.url);

try {
  await sql`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
  const applied = new Set((await sql<{ name: string }[]>`select name from schema_migrations`).map(row => row.name));
  for (const name of (await readdir(dir)).filter(file => file.endsWith('.sql')).sort()) {
    if (applied.has(name)) continue;
    const migration = await readFile(new URL(name, dir), 'utf8');
    await sql.begin(async tx => {
      await tx.unsafe(migration);
      await tx`insert into schema_migrations (name) values (${name})`;
    });
    console.log(`applied ${name}`);
  }
} finally {
  await sql.end();
}
