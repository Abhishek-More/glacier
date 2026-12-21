-- Native account credentials stay on Railway. No channel is allowed to send on registration.
alter table publication_control add column comments_paused boolean not null default false;

create table comment_settings (
  channel_id uuid primary key references channels on delete cascade,
  account_id text not null unique check (account_id <> ''),
  mode text not null default 'off' check (mode in ('off', 'shadow', 'live')),
  first_enabled boolean not null default false,
  replies_enabled boolean not null default false,
  daily_limit int not null default 30 check (daily_limit between 1 and 500),
  enabled_at timestamptz,
  first_since timestamptz,
  replies_since timestamptz,
  last_poll_at timestamptz,
  last_sync_at timestamptz,
  limited_until timestamptz,
  error text,
  updated_at timestamptz not null default now()
);

-- A null video is the brand default. Generating a bank never approves it.
create table comment_templates (
  id uuid primary key default gen_random_uuid(),
  niche_id uuid not null references niches on delete cascade,
  video_id uuid references videos on delete cascade,
  first_comment text not null default '' check (length(first_comment) <= 500),
  replies jsonb not null default '[]' check (jsonb_typeof(replies) = 'array' and jsonb_array_length(replies) <= 40),
  approved_at timestamptz,
  updated_at timestamptz not null default now(),
  unique nulls not distinct (niche_id, video_id)
);

-- Null external_id is our first comment. Meta callbacks provide untrusted IDs only;
-- body, author and occurrence time come from the platform before classification.
create table comments (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references comment_settings on delete cascade,
  post_id text not null,
  video_id uuid references videos on delete set null,
  external_id text,
  author_id text,
  body text not null default '',
  occurred_at timestamptz not null default now(),
  state text not null default 'pending' check (state in
    ('pending','review','quarantined','ready','shadow','sending','replied','ignored','failed','unknown')),
  intent text,
  response text check (length(response) between 1 and 500),
  manual boolean not null default false,
  reply_id text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (channel_id, external_id)
);
create unique index comments_first on comments (channel_id, post_id) where external_id is null;
create index comments_work on comments (channel_id, created_at) where state in ('pending','ready','sending');
create index comments_activity on comments (channel_id, updated_at desc);
