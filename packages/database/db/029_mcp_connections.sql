-- Claude apps the admin allowed to use /mcp. Tokens are signed, not stored; deleting a row cuts them all off.
create table mcp_connections (
  id uuid primary key default gen_random_uuid(),
  client_id text not null,
  redirect_uri text not null,
  -- PKCE: only whoever started this sign-in can finish it.
  challenge text not null,
  created_at timestamptz not null default now(),
  -- Null until Claude trades in its one-time code.
  connected_at timestamptz,
  -- Which refresh token is current. Each one works once.
  version int not null default 0,
  refreshed_at timestamptz,
  last_used_at timestamptz
);
