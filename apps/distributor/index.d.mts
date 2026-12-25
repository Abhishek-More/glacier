import type postgres from 'postgres';

/** Days a brand's cloud automation runs from its cloud_pilot_start. */
export const CLOUD_PILOT_DAYS: number;

/** Thrown when publication_control.paused holds an automated handoff. Nothing was queued; the row stays resumable. */
export class PublicationPaused extends Error {}

/** Stores an MP4. Returns its public address (used as preview_url). */
export function upload(file: string): Promise<string>;

/** Whether one of these accounts already has a post, other than a failed one, in the same minute. */
export function slotOccupied(sql: postgres.Sql, date: Date, accountIds: string[]): Promise<boolean>;

/**
 * Queues a QA-passed pipeline video (status 'generating') on its niche's automated YouTube, Instagram and Facebook
 * channels at `date`, which must be a future publish_time of the niche. Content, read at handoff: `caption`, the brand's
 * disclosure only for affiliate links, any missing tip affiliate URLs, the brand default caption and
 * hashtags. Uploads once, then, under locks on publication_control and the niche, schedules it
 * ('scheduled') or, when the niche requires approval, adds drafts at `date` ('drafted').
 * Throws PublicationPaused while publication is paused, and Error on ineligible rows. The posts and the video's new
 * status are saved together, so after any failure nothing is queued and a retry is safe.
 */
export function scheduleVideo(
  sql: postgres.Sql,
  id: string,
  file: string,
  title: string,
  caption: string,
  channels: { platform: string; postiz_integration_id: string }[],
  date: Date,
  pilot?: boolean,
): Promise<'scheduled' | 'drafted'>;
