import assert from 'node:assert/strict';
import test from 'node:test';
import postgres from 'postgres';
import { open, sql, within } from '@glacier/database';

await test('media references stay in their workspace and outlive file expiration', { skip: !process.env.GLACIER_TEST_DATABASE }, async () => {
  const client = postgres(process.env.GLACIER_TEST_DATABASE, { onnotice: () => {} });
  const db = open(client);
  const [a,b] = await client`insert into workspaces (name) values ('media test A'), ('media test B') returning id`;
  try {
    const [upload] = await client`insert into manual_uploads (workspace_id, media_id, path) values (${a.id}, 'one.mp4', 'https://example.org/one.mp4') returning id`;
    const read = id => within(db, id, null, async tx => tx.execute(sql`select object_key from media_assets where id = ${upload.id}`));
    assert.equal((await read(a.id))[0].object_key, 'one.mp4');
    assert.equal((await read(b.id)).length, 0);
    const [channel] = await client`insert into accounts (workspace_id, platform, external_id, name) values (${a.id}, 'facebook', '20', 'test') returning id`;
    const [post] = await client`insert into posts (workspace_id, account_id, publish_at, media_url, upload_id)
      values (${a.id}, ${channel.id}, now(), 'https://example.org/one.mp4', ${upload.id}) returning id`;
    await assert.rejects(client`update posts set workspace_id = ${b.id} where id = ${post.id}`, { code: '23503' });
    await client`delete from manual_uploads where id = ${upload.id}`;
    const [saved] = await client`select * from posts where id = ${post.id}`;
    assert.equal(saved.workspace_id, a.id);
    assert.equal(saved.upload_id, null);
    assert.equal(saved.media_url, 'https://example.org/one.mp4');
  } finally {
    await client`delete from workspaces where id in (${a.id}, ${b.id})`;
    await client.end();
  }
});
