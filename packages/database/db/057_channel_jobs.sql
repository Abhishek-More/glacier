-- Owned by the job runner. Each channel can make progress independently.
create table channel_jobs (
  account_id text not null references accounts(id) on update cascade on delete cascade,
  kind text not null check (kind in ('comments', 'analytics')),
  claim uuid,
  claimed_until timestamptz,
  next_at timestamptz not null default now(),
  last_run timestamptz,
  failures int not null default 0,
  primary key (account_id, kind)
);
create table channel_limits (
  account_id text primary key references accounts(id) on update cascade on delete cascade,
  limited_until timestamptz not null
);
alter table channel_jobs enable row level security;
alter table channel_limits enable row level security;
-- Operators see their own channels' health. Only services can write.
grant select on channel_jobs, channel_limits to glacier_app;
create policy workspace on channel_jobs to glacier_app using (account_id in (select id from accounts));
create policy workspace on channel_limits to glacier_app using (account_id in (select id from accounts));
