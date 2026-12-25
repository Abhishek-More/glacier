-- The dashboard writes to Glacier's own queue. A request sent twice adds its posts once, and a video goes to each account once.
alter table posts add column request_id uuid, add unique (request_id, account_id);
drop index posts_video;
create unique index posts_video_account on posts (video_id, account_id) where video_id is not null;

-- A disconnected account keeps its row and published posts, so connecting it again brings its history back.
alter table accounts add column disconnected_at timestamptz;

-- When the timer last reached the publisher.
create table publisher_health (
  singleton boolean primary key default true check (singleton),
  last_seen timestamptz not null default now()
);
create view demo.publisher_health as select true as singleton, now() - interval '3 minutes' as last_seen;

create view demo.posts as
  select id, integration_id as account_id, demo.id('video:' || slug) as video_id, publish_at,
    case state when 'QUEUE' then 'queued' when 'ERROR' then 'failed' else lower(state) end as state
  from demo.postiz_posts;
grant select on demo.posts, demo.publisher_health to public;
