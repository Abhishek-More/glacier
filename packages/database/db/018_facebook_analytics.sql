-- Page media views include non-video content. Never add Reel lifetime counts to them.
create table facebook_videos (like youtube_videos including all);
create table facebook_daily (
  integration_id text not null,
  day date not null,
  views bigint not null,
  likes bigint,
  followers bigint,
  synced_at timestamptz not null default now(),
  primary key (integration_id, day)
);
