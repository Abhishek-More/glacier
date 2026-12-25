-- The assistant on Overview. Not in the demo schema: signed-out visitors never reach a real conversation.
create table chats (
  id uuid primary key,
  title text not null,
  messages jsonb not null default '[]' check (jsonb_typeof(messages) = 'array'),
  -- The reply being written. Only the request holding this id may save its answer; stopping clears it.
  run uuid,
  run_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index chats_recent on chats (updated_at desc);

create table chat_spend (
  month date primary key,
  usd numeric not null default 0
);
