create table generation_usage (
  id bigint generated always as identity primary key,
  recorded_at timestamptz not null default now(),
  video_id uuid references videos on delete set null,
  script_request_id uuid references script_requests on delete set null,
  provider text not null check (provider in ('claude','codex','elevenlabs','kokoro','render')),
  model text,
  input_tokens bigint,
  cached_tokens bigint,
  output_tokens bigint,
  equivalent_usd numeric,
  credits numeric,
  seconds numeric
);
create index generation_usage_recorded on generation_usage (recorded_at);

-- Each sync replaces a whole provider-month, never adds the balance to itself.
create table cost_reports (
  month date not null,
  provider text not null,
  lines jsonb not null default '[]' check (jsonb_typeof(lines) = 'array'),
  synced_at timestamptz,
  failed_at timestamptz,
  primary key (month, provider)
);

-- Keep receipts beyond mailbox retention without storing email content or addresses.
create table cost_receipts (
  provider text not null,
  receipt_id text not null,
  received_at timestamptz not null,
  usd numeric(12,2) not null check (usd >= 0),
  primary key (provider, receipt_id)
);
