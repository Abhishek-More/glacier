-- publish_times are wall-clock times in this zone, so a daily post keeps its local time when the clocks change.
-- Saved schedules stay in UTC until someone saves them in Automation, which stores New York times.
alter table niches add column time_zone text not null default 'UTC';
alter table demo.niches add column time_zone text not null default 'America/New_York';
update demo.niches set publish_times = case slug when 'pickleball' then '{18:00}' else '{11:00}' end::time[];
-- The same view as 023, with each slot in the brand's zone.
create or replace view demo.runs as
  with slots as (
    select c.*, ((now() at time zone n.time_zone)::date + c.day + n.publish_times[1]) at time zone n.time_zone as slot
    from demo.clips c join demo.niches n on n.slug = c.niche
  )
  select slug, 'scheduled' as state, slot, null::text as error, script, duration, preview_url,
    least(slot - interval '20 hours', now() - make_interval(hours => 2 + 3 * abs(4 - day))) as created_at, interval '354 s' as until
  from slots where day is not null
  union all
  select slug, 'rendered', null, null, script, duration, preview_url, now() - interval '7 hours', interval '346 s' from slots where day is null
  union all
  select 'kitchen-airspace', 'generating', null, null, null, null, null, now() - interval '3 minutes', interval '68 s'
  union all
  select 'chalk-bag-spills', 'generating', null, null, null, null, null, now() - interval '20 seconds', interval '0 s'
  union all
  select 'double-hit-legal', 'failed', null, 'Caption overlaps the "Play on" label between 0:12 and 0:14.', null, null, null,
    now() - interval '9 hours', interval '331 s';

-- One row once alerts are saved in System health. The comments service sends them.
create table alert_settings (
  singleton boolean primary key default true check (singleton),
  email text not null,
  -- Dashboard origin for links in emails.
  url text not null,
  post_failed boolean not null,
  channel_disconnected boolean not null,
  video_failed boolean not null,
  queue_low boolean not null,
  comments_waiting boolean not null,
  post_live boolean not null,
  -- Nothing older than this is ever emailed.
  created_at timestamptz not null default now(),
  checked_at timestamptz,
  test_requested_at timestamptz,
  -- Why the latest check could not finish.
  error text
);
-- What has been emailed. Channel and queue rows go away once the problem is fixed, so it can alert again.
create table alert_sends (key text primary key, sent_at timestamptz not null default now());

create table demo.alert_settings (like public.alert_settings including all);
insert into demo.alert_settings values (true, 'you@example.com', 'https://example.com', true, true, true, true, true, false, now(), null, null, null);
grant select on demo.alert_settings to public;
