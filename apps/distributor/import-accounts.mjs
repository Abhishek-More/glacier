import postgres from 'postgres';
import { seal, unseal, workspaceId } from '@glacier/accounts';

const key = account => `${account.platform}:${account.external_id}`;

// Undefined when the stored token no longer opens, for example after TOKEN_KEY changed. It then counts as different.
function open(sealed, owner, field) {
  if (sealed === null) return null;
  try { return unseal(sealed, owner, field); } catch { return undefined; }
}

/**
 * Mirror Postiz's connected accounts into Glacier, keeping their ids. Safe to repeat: unchanged accounts are not written.
 * Accounts someone signed in to through Glacier keep their own tokens.
 */
export function importAccounts(sql, reader) {
  return sql.begin(async tx => {
    // Read inside the lock, so a slower run can't put back an older copy. A failed read throws before any write.
    await tx`select pg_advisory_xact_lock(hashtext('import_accounts'))`;
    const rows = await reader`select id, platform, external_id, name, username, picture, secret, disabled, reconnect
      from glacier_comments.accounts`;
    const workspace_id = await workspaceId(tx);
    const stored = await tx`select * from accounts where workspace_id = ${workspace_id} for update`;

    const live = new Set(rows.map(key));
    const gone = stored.filter(a => a.imported_at && !live.has(key(a))).map(a => a.id);
    if (gone.length) await tx`delete from accounts where id = any(${gone}::text[])`;

    const known = new Map(stored.map(a => [key(a), a]));
    let copied = 0;
    for (const { platform, external_id, secret, reconnect, ...profile } of rows) {
      const owner = { workspace_id, platform, external_id };
      const account = known.get(key(owner));
      if (account && !account.imported_at) {
        // Channels point at Postiz's id. Everything else belongs to the newer sign-in.
        if (account.id === profile.id) continue;
        await tx`update accounts set id = ${profile.id}, updated_at = now() where id = ${account.id}`;
        copied++;
        continue;
      }

      // Google's lasting sign-in is the refresh token. A Page token does not expire, so it is its own.
      const [column, field] = platform === 'youtube' ? ['refresh_token', 'refresh'] : ['access_token', 'access'];
      const same = account && open(account[column], owner, field) === secret;
      // Only Google tells Glacier itself that a sign-in ended. For Pages, Postiz's word is the latest.
      const next = same ? { ...profile, reconnect: reconnect || secret === null || (platform === 'youtube' && account.reconnect) } : {
        ...profile, reconnect: reconnect || secret === null,
        access_token: null, access_expires_at: null, refresh_token: null,
        [column]: secret === null ? null : seal(secret, owner, field),
      };
      if (account && Object.keys(next).every(name => next[name] === account[name])) continue;
      if (account) await tx`update accounts set ${tx(next)}, updated_at = now() where id = ${account.id}`;
      else await tx`insert into accounts ${tx({ ...owner, ...next, imported_at: new Date() })}`;
      copied++;
    }
    return { copied, removed: gone.length, unreadable: rows.filter(r => r.secret === null).length };
  });
}

if (import.meta.main) {
  try {
    const { DATABASE_URL, POSTIZ_READER_URL } = process.env;
    if (!DATABASE_URL || !POSTIZ_READER_URL) throw new Error('Set DATABASE_URL and POSTIZ_READER_URL');
    const sql = postgres(DATABASE_URL, { max: 1, connect_timeout: 10 });
    const reader = postgres(POSTIZ_READER_URL, { max: 1, connect_timeout: 10 });
    try {
      const { copied, removed, unreadable } = await importAccounts(sql, reader);
      console.log(`Accounts from Postiz: ${copied} added or updated, ${removed} removed, ${unreadable} without a readable sign-in`);
    } finally {
      await Promise.all([sql.end(), reader.end()]);
    }
  } catch (error) {
    // Never the whole error: it can hold a connection URL or query values.
    console.error('Account import failed:', error.code ?? error.message);
    process.exitCode = 1;
  }
}
