import 'server-only';
import { and, eq, type Tx } from '@glacier/database';
import { media_assets } from '@glacier/database/schema';

/** Resolve a file inside the same workspace transaction that saves the post. Call keepUploads first. */
export async function asset(tx: Tx, source: 'upload' | 'library', id: string, kind: 'video' | 'cover') {
  const [row] = await tx.select({ path: media_assets.path, key: media_assets.object_key, still: media_assets.still_url })
    .from(media_assets).where(and(eq(media_assets.source, source), eq(media_assets.id, id), eq(media_assets.kind, kind)));
  return row?.path ? { ...row, path: row.path } : null;
}
