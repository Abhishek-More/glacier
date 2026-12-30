// A migration runs on production before the code that needs it, and undoing a deploy doesn't undo it.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const dir = new URL('./db/', import.meta.url);
const files = readdirSync(dir).filter(name => name.endsWith('.sql')).sort();
/** Can lose data, break the version that is still running, or open up someone's rows. Matches too much rather than too little. */
const RISKY = /\b(drop|truncate|delete\s+from|rename|set\s+not\s+null|type\s+\w+\s+using|disable\s+row\s+level|no\s+force\s+row\s+level|security\s+definer|bypassrls)\b|\balter\s+column\s+\S+\s+(set\s+data\s+)?type\b|\busing\s*\(\s*true\s*\)/i;

const risky = sql => RISKY.test(sql.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, ''));

await test('risky migrations are named so that the owner has to approve them', () => {
  // Everything before 063 ran before this rule.
  const unmarked = files.filter(name => name >= '063' && !name.endsWith('.approve.sql') && risky(readFileSync(new URL(name, dir), 'utf8')));
  assert.deepEqual(unmarked, [], 'Name these NNN_name.approve.sql, or change them so that nothing is dropped, renamed or deleted.');
});

await test('every migration has its own number', () => {
  const numbers = files.map(name => name.slice(0, 3));
  assert.deepEqual(numbers.filter((number, i) => numbers.indexOf(number) !== i), []);
});

await test('what counts as risky', () => {
  for (const sql of ['alter table a drop column b;', 'DROP TABLE a;', 'delete from a;', 'alter table a alter column b type int;', 'alter table a rename to b;', 'create policy p on a using (true);', 'alter table a alter b set not null;']) assert.ok(risky(sql), sql);
  for (const sql of ['create table a (id int not null);', 'alter table a add column b text not null default \'\';', '-- never drop this\ncreate index i on a (b);', 'grant select, insert, delete on a to glacier_app;']) assert.ok(!risky(sql), sql);
});
