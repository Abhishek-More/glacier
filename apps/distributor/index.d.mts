import type postgres from 'postgres';

/** Days a brand's cloud automation runs from its cloud_pilot_start. */
export const CLOUD_PILOT_DAYS: number;

/** Thrown when publication_control.paused holds an automated handoff. Nothing was posted; the row stays resumable. */
export class PublicationPaused extends Error {}

/** Uploads an MP4 to Postiz media. Returns its media id and public path (used as preview_url). */
export function upload(file: string): Promise<{ id: string; path: string }>;

export function slotOccupied(date: Date, integrations: string[]): Promise<boolean>;

/**
 * Hands a QA-passed pipeline video (status 'generating') to Postiz on its niche's automated, non-TikTok channels at
 * `date`, which must be a future UTC publish_time of the niche. Content, read at handoff: `caption`, the brand's
 * disclosure only for affiliate links, any missing tip affiliate URLs, the brand default caption and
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
  pilot?: boolean,
): Promise<'scheduled' | 'drafted'>;
