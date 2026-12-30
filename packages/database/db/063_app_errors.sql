-- What went wrong while Glacier ran, one row per kind of problem. For whoever looks after this Glacier: it belongs to no
-- workspace, and without a policy the dashboard's own role can't read it.
create table app_errors (
  -- The same for every time it happens; see apps/distributor/errors.ts.
  id text primary key,
  -- The page, action or job it happened in.
  place text not null,
  message text not null,
  stack text not null,
  -- The commit that was running the last time.
  release text not null default '',
  count integer not null default 1,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  emailed_at timestamptz
);
alter table app_errors enable row level security;
