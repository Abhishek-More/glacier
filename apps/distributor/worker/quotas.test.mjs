import assert from 'node:assert/strict';
import test from 'node:test';
import postgres from 'postgres';
import { open, within, recordUpload, reserveUpload } from '@glacier/database';
import { drainCleanup, expireFiles, reconcile } from '../storage.ts';

// Only run against a disposable database. Freeze all changes in an outer transaction
// for retention checks, and use separate committed transactions for admission races.
const url = process.env.GLACIER_TEST_DATABASE;
await test('quota reservations isolate members, workspaces and concurrent uploads', { skip: !url }, async t => {
  const c = postgres(url, { onnotice: () => {} }), db = open(c);
  t.after(() => c.end());
  assert.equal((await c`select from workspaces where not studio`).length, 0);
  assert.equal((await c`select from storage_usage where bytes>0`).length, 0);
  const [before] = await c`select * from storage_policy`;
  const [a,b] = await c`insert into workspaces(name,email) values('a','a@example.test'),('b','b@example.test') returning id`;
  try {
    const [owner] = await c`select id from members where workspace_id=${a.id}`;
    const [other] = await c`select id from members where workspace_id=${b.id}`;
    const [member] = await c`insert into members(workspace_id,email,role) values(${a.id},'member@example.test','editor') returning id`;
    const reserve = (ws, who, size, bucket=null) => within(db, ws.id, who.id, tx =>
      reserveUpload(tx, 'test.mp4', size, 'https://test/' + crypto.randomUUID(), null, bucket));
    assert.match((await reserve(a, owner, 1, 'test-bucket')).error, /hourly/);
    await assert.rejects(reserve(a, other, 1));
    const results = await Promise.all([reserve(a, member, 250000000),reserve(a, member, 250000000),reserve(a, member, 250000000)]);
    assert.equal(results.filter(r => r.id).length, 2);
    assert.match(results.find(r => r.error).error, /Your storage/);
    const id = results.find(r => r.id).id;
    const hidden = await within(db,a.id,owner.id,async tx => tx.execute('select id from upload_staging'));
    assert.equal(hidden.length, 0);
    await c`update upload_staging set writing=true where id=${id}`;
    const [{target_path}] = await c`select target_path from upload_staging where id=${id}`;
    await within(db,a.id,member.id,tx=>recordUpload(tx,id,target_path,'video'));
    assert.match((await reserve(a,member,1)).error,/Your storage/);
    await c`update workspaces set storage_limit=500000000 where id=${a.id}`;
    assert.match((await reserve(a,owner,1)).error,/workspace/);
    await c`update workspaces set storage_limit=1000000000 where id=${a.id}`;
    await reconcile(db,'test-bucket',[{path:target_path,bytes:250000000},{path:'unmanaged',bytes:1000}]);
    await c`update storage_policy set capacity=500001100`;
    const race = await Promise.all([reserve(a,owner,100,'test-bucket'),reserve(b,other,100,'test-bucket')]);
    assert.equal(race.filter(r=>r.id).length,1);
    assert.match(race.find(r=>r.error).error,/Glacier/);
    await c`update storage_policy set audited_at=now()-interval '4 hours'`;
    assert.match((await reserve(a,owner,1,'test-bucket')).error,/hourly/);
  } finally {
    await c`delete from workspaces where id in (${a.id},${b.id})`;
    await c`delete from storage_cleanup where workspace_id in (${a.id},${b.id})`;
    await c`update storage_policy set ${c(before,'capacity','unmanaged','bucket','audited_at')}`;
  }
});

await test('cleanup respects the last destination, retries deletion and preserves post text', { skip: !url }, async t => {
  const c=postgres(url,{onnotice:()=>{}});
  t.after(()=>c.end());
  await assert.rejects(open(c).transaction(async db => {
    const tx=db.session.client;
    assert.equal((await tx`select from manual_uploads`).length,0);
    assert.equal((await tx`select from upload_staging`).length,0);
    await tx`delete from storage_cleanup`;
    await tx`update storage_policy set installed_at=now()-interval '5 days'`;
    const [{id:w}]=await tx`insert into workspaces(name) values('retention') returning id`;
    const [{id:a}]=await tx`insert into accounts (workspace_id,platform,external_id,name) values (${w},'facebook','301','A') returning id`;
    const add=async (path,state,days,age=20) => {
      const [{id}]=await tx`insert into manual_uploads(workspace_id,path,media_id,size,created_at)
        values(${w},${path},${path},100,now()-${age}*interval '1 day') returning id`;
      if (state) await tx`insert into posts(workspace_id,account_id,media_url,upload_id,state,publish_at,updated_at,title)
        values(${w},${a},${path},${id},${state},now(),now()-${days}*interval '1 day','Keep this')`;
      return id;
    };
    const shared=await add('shared','published',5);
    await tx`insert into posts(workspace_id,account_id,media_url,upload_id,state,publish_at)
      values(${w},${a},'shared',${shared},'queued',now()+interval '1 day')`;
    await add('recent','published',1);
    await add('draft','draft',13);
    await add('expired','draft',15);
    await add('retry','failed',6);
    await add('failed','failed',8);
    await add('unused',null,0);
    await add('fresh',null,0,0);
    await add('published','published',3);
    await tx`update manual_uploads set still_url='preview',still_bytes=10 where path='published'`;
    await tx`insert into upload_staging(workspace_id,name,size,updated_at,target_path,multipart_id,object_key)
      values(${w},'test.mp4',50,now()-interval '2 hours','https://store/multipart','session','multipart')`;
    await expireFiles(db);
    assert.deepEqual((await tx`select path from manual_uploads order by path`).map(r=>r.path),['draft','fresh','recent','retry','shared']);
    assert.equal((await tx`select from posts where media_expired and title='Keep this'`).length,2);
    await assert.rejects(tx.savepoint(s=>s`update posts set state='queued' where media_url='expired'`),{code:'P0601'});
    await tx`update posts set media_url='replacement',state='queued' where media_url='expired'`;
    const deleted=[],aborted=[];
    await drainCleanup(db,async path=>{if(path==='unused') throw Error('timeout');deleted.push(path);}, async (key,session)=>aborted.push([key,session]));
    assert.deepEqual(aborted,[['multipart','session']]);
    assert.deepEqual(deleted.sort(),['expired','failed','published']);
    assert.equal((await tx`select bytes from storage_cleanup where path='unused'`)[0].bytes,'100');
    await tx`update storage_cleanup set due=now() where path='unused'`;
    await drainCleanup(db,async path=>deleted.push(path));
    assert.ok(deleted.includes('unused'));
    assert.deepEqual((await tx`select path from storage_cleanup`).map(r=>r.path),['preview']);
    throw Error('rollback fixture');
  }),/rollback fixture/);
});
