import { openAsBlob } from 'node:fs';
import { store } from '@glacier/storage';

export const accounts = sql => sql`
  select id, platform, name, case when reconnect then 'signed out' when disabled then 'turned off' else 'connected' end as state
  from accounts where disconnected_at is null order by platform, name`;

// Throws unless every id is an account that can post. A signed-out one is fine: only its own post fails, or goes out if
// someone reconnects it in time.
async function checkAccounts(sql, ids) {
  const rows = await sql`select id, name, disabled from accounts where id = any(${ids}::text[]) and disconnected_at is null`;
  for (const id of ids) {
    const account = rows.find(row => row.id === id);
    if (!account) throw new Error(`Channel ${id} is not connected`);
    if (account.disabled) throw new Error(`Channel ${account.name} (${id}) is turned off`);
  }
}

// Uploads a file and drafts it on each channel, all or none. Returns [{accountId, postId}].
export async function draftFile(sql, file, title, caption, ids) {
  await checkAccounts(sql, ids);
  const body = await openAsBlob(file, { type: 'video/mp4' });
  const media_url = await store({ size: body.size, body });
  return sql.begin(async tx => {
    const accounts = await tx`select id, workspace_id from accounts where id = any(${ids}::text[])`;
    if (accounts.length !== ids.length) throw new Error('One of these channels is not connected');
    const rows = await tx`
      insert into posts ${tx(accounts.map(({ id, workspace_id }) => ({
        workspace_id, account_id: id, video_id: null, state: 'draft', publish_at: new Date(), title, caption, media_url, visibility: 'public',
      })))} returning id, account_id`;
    // After the insert, whose foreign key makes a disconnect wait for us: checked earlier, an account could still go away.
    await checkAccounts(tx, ids);
    return rows.map(row => ({ accountId: row.account_id, postId: row.id }));
  });
}
