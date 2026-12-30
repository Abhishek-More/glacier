-- A rate limit must not turn a queued post into a missed post, or revive one
-- already missed before the limit began. Pre-upgrade windows have no known start.
alter table channel_limits add column limited_from timestamptz;
