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
