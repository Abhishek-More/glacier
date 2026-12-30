import { openAsBlob } from 'node:fs';
import { and, inArray, isNull, sql, recordUpload, reserveUpload, within } from '@glacier/database';
import { accounts, posts } from '@glacier/database/schema';
import { storageBucket, storagePath, store } from '@glacier/storage';

export const channels = db => db.select({
  id: accounts.id, platform: accounts.platform, name: accounts.name,
  state: sql`case when ${accounts.reconnect} then 'signed out' when ${accounts.disabled} then 'turned off' else 'connected' end`,
}).from(accounts).where(isNull(accounts.disconnected_at)).orderBy(accounts.platform, accounts.name);

// Throws unless every id is an account that can post. A signed-out one is fine: only its own post fails, or goes out if
// someone reconnects it in time.
async function checkAccounts(db, ids) {
  const rows = await db.select({ id: accounts.id, name: accounts.name, disabled: accounts.disabled }).from(accounts)
    .where(and(inArray(accounts.id, ids), isNull(accounts.disconnected_at)));
  for (const id of ids) {
    const account = rows.find(row => row.id === id);
    if (!account) throw new Error(`Channel ${id} is not connected`);
    if (account.disabled) throw new Error(`Channel ${account.name} (${id}) is turned off`);
  }
}

// Uploads a file and drafts it on each channel, all or none. Returns [{accountId, postId}].
export async function draftFile(db, file, title, caption, ids) {
  await checkAccounts(db, ids);
  const body = await openAsBlob(file, { type: 'video/mp4' });
  if (body.size > 256 * 1024 * 1024) throw new Error('Videos must be 256 MB or smaller.');
  const destinations = await db.selectDistinct({ workspace: accounts.workspace_id }).from(accounts).where(inArray(accounts.id, ids));
  if (destinations.length !== 1) throw new Error('Choose channels from one workspace per upload.');
  const [{ workspace }] = destinations;
  const [owner] = await db.execute(sql`select id from members where workspace_id = ${workspace} and role = 'owner'`);
  const media_url = storagePath('mp4');
  // A trusted CLI has no web session. Charge its workspace owner, or an explicitly configured member.
  const member = process.env.GLACIER_UPLOAD_MEMBER || owner?.id || null;
  const reservation = await within(db, workspace, member, async tx => {
    const row = await reserveUpload(tx, 'upload.mp4', body.size, media_url, null, storageBucket());
    if (row.error) throw new Error(row.error);
    await tx.execute(sql`update upload_staging set writing=true, finishing_at=now() where id=${row.id}`);
    return row.id;
  });
  await store({ size: body.size, body }, 'mp4', media_url);
  return db.transaction(async tx => {
    const found = await tx.select({ id: accounts.id, workspace_id: accounts.workspace_id }).from(accounts).where(inArray(accounts.id, ids));
    if (found.length !== ids.length || found.some(row => row.workspace_id !== workspace)) throw new Error('Channel selection changed.');
    await recordUpload(tx, reservation, media_url, 'video');
    const rows = await tx.insert(posts).values(found.map(({ id, workspace_id }) => ({
      workspace_id, account_id: id, upload_id: reservation, video_id: null, state: 'draft', publish_at: new Date(), title, caption, media_url, visibility: 'public',
    }))).returning({ id: posts.id, account_id: posts.account_id });
    // After the insert, whose foreign key makes a disconnect wait for us: checked earlier, an account could still go away.
    await checkAccounts(tx, ids);
    return rows.map(row => ({ accountId: row.account_id, postId: row.id }));
  });
}
