-- Glacier no longer makes videos. The ones it made, and their topics, stay.

-- The dashboard stops writing this. Kept, with a default, so the version still running can save alerts while the new one deploys.
alter table alert_settings alter column video_failed set default false;

-- The demo's sample runs that were still being made or had failed.
create or replace view demo.runs as
  with slots as (
    select c.*, date_trunc('day', now(), 'UTC') + make_interval(days => c.day) + n.publish_times[1]::interval as slot
    from demo.clips c join demo.niches n on n.slug = c.niche
  )
  select slug, 'scheduled' as state, slot, null::text as error, script, duration, preview_url,
    least(slot - interval '20 hours', now() - make_interval(hours => 2 + 3 * abs(4 - day))) as created_at, interval '354 s' as until
  from slots where day is not null
  union all
  select slug, 'rendered', null, null, script, duration, preview_url, now() - interval '7 hours', interval '346 s' from slots where day is null;

-- Offers to write a script or make a video can't be carried out any more.
update chat_changes set state = 'replaced', decided_at = now() where state in ('waiting', 'failed') and action->>'type' = 'script';
