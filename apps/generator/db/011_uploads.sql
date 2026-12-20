-- Temporary staging for chunked dashboard uploads. A row lives only until its bytes reach Postiz (then the
-- verified media moves to manual_uploads) or it is swept after an hour without progress. Chunks arrive in order.
create table upload_staging (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 5 and 100),
  size bigint not null check (size > 0),
  received bigint not null default 0 check (received <= size),
  next_seq int not null default 0,
  finishing_at timestamptz,
  updated_at timestamptz not null default now()
);

create table upload_chunks (
  upload_id uuid not null references upload_staging on delete cascade,
  seq int not null check (seq >= 0),
  data bytea not null,
  primary key (upload_id, seq)
);

-- MP4 is already compressed: skip TOAST compression attempts.
alter table upload_chunks alter column data set storage external;
