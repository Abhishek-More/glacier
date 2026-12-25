-- The hosted video pipeline has its own restricted login. It adds posts to the queue and checks that accounts can post,
-- but never sees their sign-ins.
do $$
begin
  if exists (select from pg_roles where rolname = 'glacier_glow') then
    grant select, insert on posts to glacier_glow;
    grant select on workspaces to glacier_glow;
    grant select (id, workspace_id, platform, external_id, name, disabled, reconnect, disconnected_at) on accounts to glacier_glow;
  end if;
end
$$;
