-- Glacier's own publishing queue: one row per post on one account. Empty until posts move over from Postiz.
create table posts (
  -- Posts copied from Postiz keep their ids, so videos, deliveries and saved counters still match.
  id text primary key default gen_random_uuid()::text,
  workspace_id uuid not null references workspaces,
  account_id text not null references accounts on update cascade on delete cascade,
  video_id uuid references videos on delete set null,
  state text not null default 'draft' check (state in ('draft', 'queued', 'publishing', 'published', 'failed')),
  publish_at timestamptz not null,
  title text not null default '',
  caption text not null default '',
  -- Facebook only knows public and draft, Instagram only public.
  visibility text not null default 'public' check (visibility in ('public', 'unlisted', 'private')),
  media_url text not null check (media_url <> ''),
  -- The platform's own handle for this upload, saved before anything can go live. Every retry asks the platform about it
  -- first, which is what stops a second copy. Only cleared when the platform said the post did not go out.
  upload jsonb,
  -- When the handle last changed.
  upload_started_at timestamptz,
  attempts int not null default 0,
  -- When to look at a publishing post again.
  next_at timestamptz,
  -- One run owns a post at a time. A crashed run loses it when the claim ends.
  claim uuid,
  claimed_until timestamptz,
  release_id text,
  release_url text,
  published_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index posts_due on posts (publish_at) where state in ('queued', 'publishing');
create index posts_account on posts (account_id, publish_at desc);
create index posts_video on posts (video_id);
