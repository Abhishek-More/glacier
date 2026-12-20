-- Drafts are not videos. Only an explicit selection links a draft to an unscheduled render.
create table script_requests (
  id uuid primary key default gen_random_uuid(),
  tip_id uuid not null references tips,
  brief text not null default '' check (length(brief) <= 500),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  narration jsonb,
  error text,
  video_id uuid unique references videos,
  check (narration is null or error is null),
  check (video_id is null or narration is not null)
);

create index script_requests_pending on script_requests (created_at) where narration is null and error is null;
