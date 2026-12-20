import postgres from 'postgres';

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL in the repo-root .env');

// One shot for launchd: a single upsert, then exit so Neon can suspend.
const sql = postgres(process.env.DATABASE_URL, { onnotice: () => {} });
try {
  await sql`insert into generator_health (singleton, last_seen) values (true, now()) on conflict (singleton) do update set last_seen = excluded.last_seen`;
} finally {
  await sql.end();
}
