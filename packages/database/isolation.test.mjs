// One customer must never see or change another's rows. Every table is checked, new ones included.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import postgres from 'postgres';
import { open, sql, within } from '@glacier/database';

const client = postgres(process.env.GLACIER_TEST_DATABASE, { idle_timeout: 1, onnotice: () => {} });
const db = open(client);

/** Tables that belong to nobody: whether the shared services are running. Anything else has to be private. */
const SHARED = ['generator_health', 'publisher_health'];
/** The operator's own bills, which no customer sees, not even the one the rows below belong to. */
const OPERATOR = ['cost_receipts', 'cost_reports'];

const SECRET = 'belongs-to-alpha';
/** Which of a workspace's rows a column points at. */
const LINKS = {
  workspace_id: 'workspaces', member_id: 'members', uploaded_by: 'members', niche_id: 'niches', account_id: 'accounts', integration_id: 'accounts',
  channel_id: 'channels', tip_id: 'tips', product_id: 'products', tag_id: 'tags', post_id: 'posts', upload_id: 'upload_staging',
};
/** Values a check in the database insists on. A new table with a check of its own needs a line here. */
const VALUES = {
  accounts: { platform: 'youtube' }, channels: { platform: 'youtube' }, members: { role: 'editor' }, videos: { status: 'rendered' }, audience: { kind: 'age' },
  channel_jobs: { kind: 'analytics' }, deliveries: { state: 'pending' }, upload_staging: { size: 1 },
};
const BY_TYPE = {
  uuid: () => randomUUID(), text: () => SECRET, jsonb: () => ({ text: SECRET }), date: () => '2026-01-01', timestamptz: () => new Date(), _text: () => [SECRET], bytea: () => Buffer.from(SECRET),
};

const columns = await client`select c.table_name as "table", c.column_name as name, c.udt_name as type, c.column_default is null and c.is_nullable = 'NO' as needed
  from information_schema.columns c join information_schema.tables t using (table_schema, table_name) where c.table_schema = 'public' and t.table_type = 'BASE TABLE'`;
const tables = Map.groupBy(columns, column => column.table);
const readable = (await client`select c.relname as name, c.relkind as kind from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p')
  and has_any_column_privilege('glacier_app', c.oid, 'select') order by 1`);

/** A row of `table` that belongs to the workspace whose ids are given. */
function row(table, ids) {
  const fixed = VALUES[table] ?? {};
  return Object.fromEntries(tables.get(table).flatMap(({ name, type, needed }) => {
    if (name === 'id') return [[name, ids[table]]];
    if (name in LINKS && LINKS[name] !== table) return [[name, ids[LINKS[name]]]];
    if (table === 'deliveries' && name === 'video_id') return [[name, ids.videos]];
    if (name in fixed) return [[name, fixed[name]]];
    if (name === 'email') return [[name, `${ids.workspaces}@example.test`]];
    return needed ? [[name, (BY_TYPE[type] ?? (() => 1))()]] : [];
  }));
}

/** A workspace with one row in every table. Links aren't checked meanwhile, so the order doesn't matter. */
async function fill() {
  const ids = Object.fromEntries([...tables.keys()].map(name => [name, randomUUID()]));
  await client.begin(async tx => {
    await tx`set local session_replication_role = replica`;
    for (const name of tables.keys()) {
      // Closed to the dashboard, or one row for everyone.
      if (['schema_migrations', 'generation_usage', 'storage_policy', ...SHARED].includes(name)) continue;
      const values = row(name, ids);
      for (const [column, value] of Object.entries(values)) if (value !== null && value?.constructor === Object) values[column] = tx.json(value);
      await tx`insert into ${tx(name)} ${tx(values)} on conflict do nothing`;
    }
  });
  return ids;
}

const alpha = await fill();
const beta = await fill();
const as = (ids, fn) => within(db, ids?.workspaces ?? null, ids?.members ?? null, fn);
/** Every row of a table this workspace can see, as text. Some columns can't be read, such as sealed tokens. */
async function seen(ids, name) {
  const list = (await client`select attname as name from pg_attribute where attrelid = ${`public.${name}`}::regclass and attnum > 0 and not attisdropped
    and has_column_privilege('glacier_app', attrelid, attnum, 'select')`).map(column => `"${column.name}"`).join(', ');
  return as(ids, async tx => (await tx.execute(sql.raw(`select to_jsonb(r)::text as text from (select ${list} from public."${name}") r`))).map(r => r.text));
}
const refused = async promise => {
  try {
    return (await promise).count;
  } catch (error) {
    const { code } = error.cause ?? error;
    if (code === '42501') return 0;
    throw error;
  }
};

await test('nobody can read another workspace’s rows', async t => {
  for (const { name } of readable.filter(({ name }) => !SHARED.includes(name))) await t.test(name, async () => {
    const [own, other, nobody] = [await seen(alpha, name), await seen(beta, name), await seen(null, name)];
    if (OPERATOR.includes(name)) return assert.deepEqual([own, other, nobody], [[], [], []]);
    // Without this, a table the setup above left empty would always pass.
    if (name !== 'retained_stills') assert.ok(own.length, `${name} has no row to test with`);
    const leaked = other.filter(text => own.includes(text));
    assert.deepEqual(leaked, []);
    assert.deepEqual(nobody, [], 'without a workspace there is nothing to see');
  });
});

await test('nobody can change or delete another workspace’s rows', async t => {
  for (const { name, kind } of readable) if (kind === 'r' && !SHARED.includes(name)) await t.test(name, async () => {
    const [before] = await client`select md5(coalesce(string_agg(r::text, '' order by r::text), '')) as hash from ${client(name)} r`;
    const names = tables.get(name).map(c => c.name), mine = names.includes('id') ? 'id' : names.find(column => column in LINKS);
    const where = mine ? `where "${mine}"::text = '${alpha[LINKS[mine] ?? name]}'` : '';
    for (const change of [`update public."${name}" set "${names[0]}" = "${names[0]}" ${where}`, `delete from public."${name}" ${where}`]) {
      assert.equal(await refused(as(beta, tx => tx.execute(sql.raw(change)))), 0, change);
    }
    const [after] = await client`select md5(coalesce(string_agg(r::text, '' order by r::text), '')) as hash from ${client(name)} r`;
    assert.equal(after.hash, before.hash);
  });
});

await test('nobody can add rows to another workspace', async t => {
  const writable = await client`select c.relname as name from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
    and has_any_column_privilege('glacier_app', c.oid, 'insert') order by 1`;
  for (const { name } of writable) await t.test(name, async () => {
    const values = row(name, { ...alpha, [name]: randomUUID() });
    const add = client.begin(async tx => {
      await tx`select set_config('app.workspace', ${beta.workspaces}, true), set_config('app.member', ${beta.members}, true), set_config('role', 'glacier_app', true)`;
      for (const [column, value] of Object.entries(values)) if (value?.constructor === Object) values[column] = tx.json(value);
      await tx`insert into ${tx(name)} ${tx(values)}`;
    });
    await assert.rejects(add, { code: '42501' });
  });
});

await test('the signed-out demo shows no real rows', async t => {
  const relations = await client`select c.relname as name from pg_class c where c.relnamespace = 'demo'::regnamespace and c.relkind in ('r', 'v', 'm')
    and has_any_column_privilege('glacier_app', c.oid, 'select') order by 1`;
  assert.ok(relations.length);
  const real = [SECRET, ...Object.values(alpha), ...Object.values(beta)];
  for (const { name } of relations) await t.test(name, async () => {
    const rows = await as(null, tx => tx.execute(sql.raw(`select to_jsonb(r)::text as text from demo."${name}" r`)));
    assert.deepEqual(rows.filter(r => real.some(value => r.text.includes(value))), []);
  });
});

await test('sealed sign-ins can’t be read through the dashboard', async () => {
  for (const [table, column] of [['accounts', 'access_token'], ['accounts', 'refresh_token'], ['meta_apps', 'app_secret']]) {
    await assert.rejects(as(alpha, tx => tx.execute(sql.raw(`select ${column} from ${table}`))), error => error.cause.code === '42501');
  }
});
