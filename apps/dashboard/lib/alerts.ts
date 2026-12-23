/** Columns of alert_settings. apps/distributor/comments/alerts.mjs decides when each one fires. */
export const ALERTS = [
  { key: 'post_failed', label: 'A post fails', detail: 'Within 30 minutes, with the reason and a link to fix it', on: true },
  { key: 'channel_disconnected', label: 'A channel disconnects', detail: 'Within 30 minutes, with the number of posts it affects', on: true },
  { key: 'video_failed', label: 'A video fails to finish', detail: 'With the reason and a link to the run', on: true },
  { key: 'queue_low', label: 'A brand is running out of posts', detail: 'Nothing scheduled for 2 days, or under 2 days of topics left', on: true },
  { key: 'comments_waiting', label: 'Comments are waiting', detail: 'Once a morning, only if some need a reply', on: true },
  { key: 'post_live', label: 'A post goes live', detail: 'Posts that go out together share one email', on: false },
] as const;

export type AlertSettings = Record<(typeof ALERTS)[number]['key'], boolean> & {
  email: string; checked_at: Date | null; test_requested_at: Date | null; error: string | null;
};
