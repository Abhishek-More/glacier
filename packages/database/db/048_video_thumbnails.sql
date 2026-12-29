-- A still from each library video. It stays after the video's file is deleted, 30 days after it was posted.
alter table videos add column thumbnail_url text;

-- The same view as before, with that column at the end.
create or replace view demo.videos as
  select demo.id('video:' || r.slug) as id, demo.id('tip:' || r.slug) as tip_id,
    case when r.slug = 'crosscourt-dink-clearance' then 'drafted' else r.state end as status,
    coalesce((select array_agg(p.id order by p.id) from demo.calendar_posts p where p.slug = r.slug), '{}') as post_ids,
    r.error, r.created_at, case when r.state = 'generating' then now() - interval '5 seconds' else r.created_at + r.until + interval '8 s' end as updated_at,
    r.script, (select s.name from demo.steps s where s.at = r.until) as stage,
    case when r.state = 'generating' then case when r.until > interval '0 s' then 64 end when r.state <> 'failed' then 100 end as progress,
    (select jsonb_agg(jsonb_build_object('name', s.name, 'at', r.created_at + s.at) order by s.at) from demo.steps s where s.at <= r.until) as stages,
    r.duration as duration_seconds, r.preview_url, case when r.script is not null then r.created_at + interval '330 s' end as rendered_at,
    case when r.slot is not null then t.niche_id end as pipeline_niche_id, r.slot as scheduled_at,
    case when r.preview_url is not null then 'demo-' || r.slug end as media_id,
    case when r.slot is not null then r.created_at + interval '352 s' end as submission_started_at,
    null::uuid as distribution_lease, null::jsonb as narration, null::timestamptz as preview_requested_at, null::text as preview_error,
    null::text as thumbnail_url
  from demo.runs r join demo.tips t on t.id = demo.id('tip:' || r.slug);
