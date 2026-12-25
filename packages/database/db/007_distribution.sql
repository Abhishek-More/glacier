-- Distribution lease: only the holder may upload or submit a video to Postiz. It expires so a crashed
-- upload can be retried; once submission_started_at is set, nothing reclaims the row.
alter table videos
  add column distribution_lease uuid,
  add column distribution_lease_until timestamptz;
