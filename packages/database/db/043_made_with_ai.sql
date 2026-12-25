-- Whether Instagram is told that a post was made with AI. True for the posts from before Compose asked, which were all marked.
alter table posts add column made_with_ai boolean not null default true;

create or replace view demo.posts as
  select id, integration_id as account_id, demo.id('video:' || slug) as video_id, publish_at,
    case state when 'QUEUE' then 'queued' when 'ERROR' then 'failed' else lower(state) end as state, true as made_with_ai
  from demo.calendar_posts;
