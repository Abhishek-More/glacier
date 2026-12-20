-- Opt-in automation: a niche publishes only at the UTC times listed here, e.g. '{15:00,21:30}'.
alter table niches add column publish_times time[] not null default '{}';

-- Automated rows carry pipeline_niche_id and scheduled_at; manual CLI rows leave both null.
alter table videos
  add column pipeline_niche_id uuid references niches,
  add column scheduled_at timestamptz,
  add column qa_passed_at timestamptz,
  add column postiz_media_id text,
  add column submission_started_at timestamptz,
  drop constraint videos_status_check,
  add constraint videos_status_check check (status in ('generating', 'rendered', 'drafted', 'scheduled', 'published', 'failed')),
  add constraint videos_pipeline_slot_check check (pipeline_niche_id is null or scheduled_at is not null);

-- One automated job per niche slot, and one automated job per tip whatever its outcome.
create unique index videos_pipeline_slot_key on videos (pipeline_niche_id, scheduled_at);
create unique index videos_pipeline_tip_key on videos (tip_id) where pipeline_niche_id is not null;
