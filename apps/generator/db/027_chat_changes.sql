-- Changes the assistant offered. Nothing in `action` runs until the operator presses the card's button, which claims the row.
create table chat_changes (
  id uuid primary key,
  chat_id uuid not null references chats on delete cascade,
  -- What it touches, such as post:<id>. A newer offer for the same thing replaces the older one.
  targets text[] not null,
  action jsonb not null,
  -- What the card shows, so the assistant can be told what it offered.
  view jsonb not null,
  state text not null default 'waiting' check (state in ('waiting', 'working', 'done', 'failed', 'dismissed', 'replaced')),
  results jsonb,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index chat_changes_chat on chat_changes (chat_id, created_at);
