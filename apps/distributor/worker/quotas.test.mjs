import assert from 'node:assert/strict';
import test from 'node:test';
import postgres from 'postgres';
import { open, within, recordUpload, reserveUpload } from '@glacier/database';
import { classify } from '../comments/ai.mjs';
import { budget } from '../comments/budget.mjs';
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

await test('without AI sorting, only an exact keyword gets an automatic reply', { skip: !url }, async t => {
  const c = postgres(url, { onnotice: () => {} }), db = open(c);
  t.after(() => c.end());
  const [{ id }] = await c`insert into workspaces (name, plan) values ('plans', 'free') returning id`;
  try {
    const replies = [{ intent: 'HOURS', description: 'Asks when we are open', keyword: 'hours', text: 'We open at 9.' }];
    const sort = text => classify(text, replies, budget(db, id));
    assert.equal(await sort('Hours'), 'HOURS');
    assert.equal(await sort('when do you open?'), 'REVIEW');
    // The other plans get as far as asking the model, which tests have no key for.
    for (const plan of ['beta', 'creator', 'team']) {
      await c`update workspaces set plan = ${plan} where id = ${id}`;
      await assert.rejects(sort('when do you open?'), /OPENAI_API_KEY/);
    }
  } finally {
    await c`delete from workspaces where id = ${id}`;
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

await test('library files and pre-quota multipart sessions stay charged through failed cleanup', { skip: !url }, async t => {
  const c=postgres(url,{onnotice:()=>{}});
  t.after(()=>c.end());
  await assert.rejects(open(c).transaction(async db => {
    const tx=db.session.client;
    await tx`delete from storage_cleanup`;
    const [{id:w}]=await tx`select id from workspaces where studio`;
    const [{id:a}]=await tx`insert into accounts(workspace_id,platform,external_id,name) values(${w},'facebook','400','test') returning id`;
    const [{id:n}]=await tx`insert into niches(workspace_id,slug,name,voice) values(${w},'review','review','voice') returning id`;
    const [{id:t}]=await tx`insert into tips(niche_id,slug,mistake,fix,why,source_url) values(${n},'review','a','b','c','d') returning id`;
    const [{id:v}]=await tx`insert into videos(tip_id,status,preview_url,thumbnail_url) values(${t},'published','https://example.invalid/file.mp4','thumb') returning id`;
    await tx`insert into posts(workspace_id,account_id,state,publish_at,media_url,video_id,published_at) values(${w},${a},'published',now()-interval '3 days','https://example.invalid/file.mp4',${v},now()-interval '3 days')`;
    await tx`insert into upload_staging(workspace_id,name,object_key,multipart_id,size,updated_at) values(${w},'old.mp4','old.mp4','pending',3000,now()-interval '2 hours')`;
    const path='https://example.invalid/file.mp4';
    await tx`insert into storage_library(path,workspace_id,bytes) values(${path},${w},1234)`;
    const [{id:b}]=await tx`insert into accounts(workspace_id,platform,external_id,name) values(${w},'facebook','401','second') returning id`;
    const [{id:queued}]=await tx`insert into posts(workspace_id,account_id,state,publish_at,media_url,video_id)
      values(${w},${b},'queued',now(),${path},${v}) returning id`;
    await expireFiles(db);
    const preview=async ()=>(await tx`select preview_url from videos where id=${v}`)[0].preview_url;
    assert.equal(await preview(),path);
    await tx`delete from posts where id=${queued}`;
    await expireFiles(db);
    assert.equal(await preview(),null);
    assert.equal((await tx`select from storage_library where path=${path}`).length,0);
    const used=async ()=>Number((await tx`select coalesce(sum(bytes),0) total from storage_usage where workspace_id=${w}`)[0].total);
    const fail=async ()=>{throw Error('timeout');};
    assert.equal(await drainCleanup(db,fail,fail),2);
    assert.equal(await used(),4234);
    await tx`update storage_cleanup set due=now()`;
    const deleted=[],aborted=[];
    assert.equal(await drainCleanup(db,async p=>deleted.push(p),async (key,id)=>aborted.push([key,id])),0);
    assert.deepEqual(deleted,[path]);
    assert.deepEqual(aborted,[['old.mp4','pending']]);
    assert.equal(await used(),0);
    throw Error('rollback fixture');
  }),/rollback fixture/);
});
