alter table videos
  add column script jsonb,
  add column stage text,
  add column progress integer check (progress between 0 and 100),
  add column stages jsonb not null default '[]',
  add column duration_seconds double precision,
  add column preview_url text,
  add column rendered_at timestamptz;

create table generator_health (
  singleton boolean primary key default true check (singleton),
  last_seen timestamptz not null default now()
);
