-- YouTube reports calendar days in Pacific time. Missing days are not zeroes.
create table youtube_daily (
  integration_id text not null,
  day date not null,
  views bigint not null,
  shorts_engaged bigint not null,
  watch_minutes bigint not null,
  average_seconds integer not null,
  likes bigint not null,
  comments bigint not null,
  shares bigint not null,
  subscribers_gained bigint not null,
  subscribers_lost bigint not null,
  synced_at timestamptz not null default now(),
  primary key (integration_id, day)
);
