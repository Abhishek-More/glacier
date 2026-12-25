import 'server-only';
import type postgres from 'postgres';
import { savedChannels } from './channel-mapping';
import { read } from './data';
import { ZONE } from './format';
import { expireDue, syncVideo } from './queue';
import { writeDb } from './studio';

export type Brand = {
  id: string;
  version: string;
  /** Display name: brand_name, else the niche name. */
  name: string;
  /** The niche's own name, the fallback for an empty brand_name. */
  niche: string;
  brand_name: string;
  status: 'active' | 'paused';
  /** 'HH:MM' slots in ZONE; empty opts the brand out of automation. */
  times: string[];
  /** False for a schedule saved in UTC, which moves an hour in ZONE when the clocks change. Saving fixes it. */
  local: boolean;
  default_caption: string;
  hashtags: string;
  approval_required: boolean;
  channels: { id: string; platform: string; automated: boolean }[];
};
// Read through to_jsonb so pages keep working until migration 025 reaches the database.
const zone = (tx: postgres.TransactionSql) => tx`coalesce(to_jsonb(n)->>'time_zone', 'UTC')`;
/** A niche's (alias n) daily times as today's 'HH:MM' in ZONE. */
export const localTimes = (tx: postgres.TransactionSql) => tx`array(select to_char(((now() at time zone ${zone(tx)})::date + t)
  at time zone ${zone(tx)} at time zone ${ZONE}, 'HH24:MI') from unnest(n.publish_times) t order by 1)`;

export const automation = () => read(async tx => {
  const [brands, [control], queued] = await Promise.all([
    tx<Brand[]>`select n.id, n.xmin::text as version, coalesce(nullif(n.brand_name, ''), n.name) as name, n.name as niche, n.brand_name, n.status,
        ${localTimes(tx)} as times, ${zone(tx)} = ${ZONE} as local,
        n.default_caption, n.hashtags, n.approval_required,
        ${savedChannels(tx)} as channels
      from niches n order by 3`,
    tx<{ paused: boolean }[]>`select paused from publication_control`,
    tx<{ niche: string }[]>`select distinct v.pipeline_niche_id as niche from posts p join videos v on v.id = p.video_id
      where p.state = 'queued' and v.pipeline_niche_id is not null`,
  ]);
  return {
    brands: [...brands],
    paused: control?.paused ?? false,
    /** Brands (niches) with automated posts waiting to go out. Manual posts don't count. */
    queued: new Set(queued.map(row => row.niche)),
  };
});

/**
 * Moves queued automated posts (every brand, or one niche) to drafts, keeping their times. Never touches manual posts.
 * `publishing` counts posts that were already on their way out. Server actions only, after requireWrite().
 */
export async function holdQueued(niche?: string) {
  const result = await writeDb().begin(async tx => {
    // A fresh fragment per query; postgres.js fragments are single-use.
    const scope = () => niche ? tx`v.pipeline_niche_id = ${niche}` : tx`v.pipeline_niche_id is not null`;
    const held = await tx<{ video: string }[]>`update posts p set state = 'draft', updated_at = now() from videos v
      where v.id = p.video_id and p.state = 'queued' and ${scope()} returning v.id as video`;
    for (const video of new Set(held.map(row => row.video))) await syncVideo(tx, video, 'Held as draft');
    const [{ publishing }] = await tx<{ publishing: number }[]>`select count(*)::int as publishing from posts p join videos v on v.id = p.video_id
      where p.state = 'publishing' and ${scope()}`;
    return { held: held.length, publishing };
  });
  expireDue();
  return result;
}
