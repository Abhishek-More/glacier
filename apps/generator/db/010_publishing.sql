-- Dashboard publishing. One brand per niche; every default keeps existing behavior: no brand rename,
-- no approval step, no new schedules, every registered channel still automated.
alter table niches
  add column brand_name text not null default '',
  add column default_caption text not null default '',
  add column hashtags text not null default '',
  add column disclosure text not null default 'I earn commissions from qualifying purchases. AI-generated voice.',
  add column approval_required boolean not null default false;

-- Automated pipeline only; manual posts may target any connected Postiz account.
alter table channels add column automated boolean not null default true;

-- The tagged link to share; products.url stays the canonical product page.
alter table products add column affiliate_url text not null default '';

-- Global switch for automated publishing.
create table publication_control (
  singleton boolean primary key default true check (singleton),
  paused boolean not null default false
);
insert into publication_control default values;

-- On-demand Postiz upload of a manual render, so the dashboard can play and post it.
alter table videos
  add column preview_requested_at timestamptz,
  add column preview_error text;

create index videos_preview_pending on videos (preview_requested_at) where preview_requested_at is not null;

-- Completed dashboard uploads to Postiz; Postiz's post list doesn't return media.
create table manual_uploads (
  id uuid primary key default gen_random_uuid(),
  media_id text not null,
  path text not null,
  created_at timestamptz not null default now()
);

-- One row per account in a manual publish request: idempotent resubmits and the media behind each post.
create table deliveries (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null,
  integration_id text not null,
  video_id uuid references videos,
  media_id text not null,
  media_path text not null,
  post_id text unique,
  state text not null check (state in ('pending', 'confirmed', 'unknown', 'rejected', 'cancelled')),
  error text,
  created_at timestamptz not null default now(),
  unique (request_id, integration_id)
);

-- A video goes to each account once; a cancelled or rejected delivery frees the account for another try.
create unique index deliveries_video_account on deliveries (video_id, integration_id)
  where video_id is not null and state not in ('cancelled', 'rejected');
create index deliveries_unresolved on deliveries (created_at) where state in ('pending', 'unknown');

-- One in-flight change per Postiz post. A row left behind means the outcome is unknown: check Postiz first.
create table post_operations (
  post_id text primary key,
  operation text not null,
  started_at timestamptz not null default now()
);
