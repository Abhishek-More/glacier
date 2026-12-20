import type postgres from 'postgres';

/** Thrown when publication_control.paused holds an automated handoff. Nothing was posted; the row stays resumable. */
export class PublicationPaused extends Error {}

/** Uploads an MP4 to Postiz media. Returns its media id and public path (used as preview_url). */
export function upload(file: string): Promise<{ id: string; path: string }>;

/**
 * Hands a QA-passed pipeline video (status 'generating') to Postiz on its niche's automated, non-TikTok channels at
 * `date`, which must be a future UTC publish_time of the niche. Content, read at handoff: the brand disclosure (standard
 * one if blank), `caption`, the tip's product affiliate_urls not already in the copy, the brand default caption and
 * hashtags. Uploads once, then, under locks on publication_control and the niche, schedules it
 * ('scheduled') or, when the niche requires approval, creates Postiz drafts at `date` ('drafted').
 * Throws PublicationPaused while publication is paused, and Error on ineligible rows; after submission starts,
 * failures mark the row 'failed' with a reconciliation error and are never retried.
 */
export function scheduleVideo(
  sql: postgres.Sql,
  id: string,
  file: string,
  title: string,
  caption: string,
  channels: { platform: string; postiz_integration_id: string }[],
  date: Date,
): Promise<'scheduled' | 'drafted'>;
