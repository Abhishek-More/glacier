-- The analytics job reads Glacier's own posts, follower totals live on the account, and Instagram gets its own tables.

-- Null until the first reading, or when the channel hides its count.
alter table accounts add column followers bigint, add column followers_at timestamptz;

create table instagram_videos (like youtube_videos including all);
-- Pacific days, like Facebook. Null means Instagram gave no number for that day, which is not zero.
create table instagram_daily (
  integration_id text not null,
  day date not null,
  views bigint,
  likes bigint,
  comments bigint,
  followers bigint,
  synced_at timestamptz not null default now(),
  primary key (integration_id, day)
);

create view demo.instagram_daily as
  select integration_id, day, views, likes, comments, gained as followers, now() - interval '20 minutes' as synced_at
  from demo.daily where platform = 'instagram';
create view demo.instagram_videos as
  select post_id, integration_id, video_id, published_at, checked_at, views, likes, comments from demo.post_stats where platform = 'instagram';
grant select on demo.instagram_daily, demo.instagram_videos to public;

-- The hosted analytics job has its own restricted login.
do $$
begin
  if exists (select from pg_roles where rolname = 'glacier_youtube') then
    grant select on posts to glacier_youtube;
    grant select, insert, update, delete on instagram_daily, instagram_videos to glacier_youtube;
    grant update (followers, followers_at) on accounts to glacier_youtube;
  end if;
end
$$;
