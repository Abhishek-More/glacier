-- A current lifetime counter per published Postiz post, separate from daily channel activity.
create table youtube_videos (
  post_id text primary key,
  integration_id text not null,
  video_id text not null,
  published_at timestamptz not null,
  checked_at timestamptz not null default now(),
  views bigint,
  likes bigint,
  comments bigint
);
