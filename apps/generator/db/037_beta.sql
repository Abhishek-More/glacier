-- The invite-only beta: who is in it, what each customer may use, and removing one completely.

alter table workspaces
  -- First sign-in. Null while an invite is unused.
  add column joined_at timestamptz,
  -- US dollars a month for chat and comment replies, counted in chat_spend. The operator's chat uses CHAT_MONTHLY_USD instead.
  add column ai_budget numeric not null default 3 check (ai_budget >= 0),
  -- Bytes of uploaded video kept at once. The operator has no limit.
  add column storage_limit bigint not null default 2147483648 check (storage_limit >= 0);

-- Null for the operator's uploads from before this.
alter table manual_uploads add column size bigint;

-- Everything else already goes with its workspace.
alter table accounts drop constraint accounts_workspace_id_fkey, add foreign key (workspace_id) references workspaces on delete cascade;
alter table posts drop constraint posts_workspace_id_fkey, add foreign key (workspace_id) references workspaces on delete cascade;

-- Brands are made when an account is connected, and removed when their last one moves away.
grant insert, delete on niches to glacier_app;
