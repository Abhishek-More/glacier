import assert from 'node:assert/strict';
import test from 'node:test';
import postgres from 'postgres';
import { open, within } from '@glacier/database';
import { readQueueHealth } from '@glacier/publisher';

await test('queue health includes expired first claims but excludes active leases and future retries',
  { skip: !process.env.GLACIER_TEST_DATABASE }, async t => {
    const c = postgres(process.env.GLACIER_TEST_DATABASE, { onnotice: () => {} });
    const db = open(c);
    t.after(() => c.end());
    const [{ id: ws }] = await c`insert into workspaces(name) values ('queue checks') returning id`;
    try {
      const [{ id }] = await c`insert into accounts(workspace_id,platform,external_id,name)
        values(${ws},'facebook','808','channel') returning id`;
      await c`insert into posts(workspace_id,account_id,state,publish_at,media_url,attempts,claimed_until,next_at)
        values (${ws},${id},'publishing',now()-interval '1 hour','stalled',0,now()-interval '15 minutes',null),
               (${ws},${id},'publishing',now()-interval '1 hour','active',0,now()+interval '1 minute',null),
               (${ws},${id},'publishing',now()-interval '1 hour','waiting',1,null,now()+interval '1 minute')`;
      const report = await within(db, ws, null, readQueueHealth);
      assert.equal(report.due, 1);
      assert.equal(report.retrying, 1);
      assert.ok(report.oldest_seconds >= 900 && report.oldest_seconds < 930);
      assert.equal((await within(db, null, null, readQueueHealth)).due, 0);
    } finally {
      await c`delete from workspaces where id=${ws}`;
    }
  });
