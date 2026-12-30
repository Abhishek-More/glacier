import { DrizzleQueryError, sql } from 'drizzle-orm';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

// Everything imports Drizzle from here, so there is only ever one copy of it.
export * from 'drizzle-orm';

export type Db = PostgresJsDatabase;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** Drizzle on a connection pool. Failed queries leave out their values, which can be tokens or people's words. */
export const open = (client: postgres.Sql): Db => drizzle({ client, paramsInErrors: false });

/** What Postgres said, for its code or the constraint. Drizzle wraps it in an error that quotes the query. Null for any other error. */
export function refusal(error: unknown): postgres.PostgresError | null {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  return cause instanceof postgres.PostgresError ? cause : null;
}

/** An error's message without the query Drizzle puts in it. For messages that are kept or shown. */
export const reason = (error: unknown) => ((error instanceof DrizzleQueryError && error.cause) || error as Error).message;

/**
 * Runs `fn` in one transaction that can only see and change this workspace's rows; null sees none. The database enforces it
 * (036_workspaces.sql), so queries inside don't have to filter. `member` is who is asking, for what belongs to one person.
 */
export function within<T>(db: Db, workspace: string | null, member: string | null, fn: (tx: Tx) => Promise<T>, mode: 'read only' | 'read write' = 'read write'): Promise<T> {
  return db.transaction(async tx => {
    // The mode too, because Drizzle would send it on its own.
    await tx.execute(sql`select set_config('app.workspace', ${workspace ?? ''}, true), set_config('app.member', ${member ?? ''}, true),
      set_config('transaction_read_only', ${mode === 'read only' ? 'on' : 'off'}, true), set_config('role', 'glacier_app', true)`);
    return fn(tx);
  });
}

/** Call in a short within() transaction before writing bytes or signing part URLs. */
export async function reserveUpload(tx: Tx, name: string, size: number, path: string, preview: string | null, bucket: string | null) {
  const [result] = await tx.execute<{ id: string | null; problem: string | null }>(sql`
    select * from reserve_upload(${name}, ${size}, ${path}, ${preview}, ${bucket})`);
  return result.id ? { id: result.id } : { error: result.problem ?? 'Could not reserve storage.' };
}

/** Atomically transfer the reserved bytes. The uploader comes from the reservation even for an automated finish. */
export async function recordUpload(tx: Tx, id: string, path: string, kind: 'video' | 'cover', still: string | null = null, bytes = 0) {
  const [saved] = await tx.execute(sql`insert into manual_uploads(id,workspace_id,uploaded_by,media_id,path,size,kind,name,still_url,still_bytes)
    select id, workspace_id, uploaded_by, ${path.split('/').pop()}, ${path}, size + ${bytes}::int, ${kind},
      name, ${still}, ${bytes} from upload_staging where id=${id} and target_path=${path} and writing
      and reserved_still >= ${bytes} and (${still}::text is null or preview_path=${still}) for update
    returning id`);
  if (!saved) throw new Error('This upload expired. Start again.');
  await tx.execute(sql`delete from upload_staging where id=${id}`);
}
