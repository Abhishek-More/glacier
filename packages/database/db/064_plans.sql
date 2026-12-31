-- What a workspace may use; see src/plans.ts. Everyone starts on beta, whose limits are the ones from before there were plans.
-- Only the operator changes it: glacier_app may update nothing here but the time zone.
alter table workspaces add column plan text not null default 'beta' check (plan in ('beta', 'free', 'creator', 'team'));
