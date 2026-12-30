import { openAsBlob } from 'node:fs';
import { and, inArray, isNull, sql } from '@glacier/database';
import { accounts, posts } from '@glacier/database/schema';
import { store } from '@glacier/storage';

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
  const media_url = await store({ size: body.size, body });
  return db.transaction(async tx => {
    const found = await tx.select({ id: accounts.id, workspace_id: accounts.workspace_id }).from(accounts).where(inArray(accounts.id, ids));
    if (found.length !== ids.length) throw new Error('One of these channels is not connected');
    const rows = await tx.insert(posts).values(found.map(({ id, workspace_id }) => ({
      workspace_id, account_id: id, video_id: null, state: 'draft', publish_at: new Date(), title, caption, media_url, visibility: 'public',
    }))).returning({ id: posts.id, account_id: posts.account_id });
    // After the insert, whose foreign key makes a disconnect wait for us: checked earlier, an account could still go away.
    await checkAccounts(tx, ids);
    return rows.map(row => ({ accountId: row.account_id, postId: row.id }));
  });
}
