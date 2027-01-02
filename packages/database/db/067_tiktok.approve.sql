-- Accounts can be on TikTok too. Only widens the check, so the version that is still running keeps working.
alter table accounts
  drop constraint accounts_platform_check,
  add constraint accounts_platform_check check (platform in ('youtube', 'facebook', 'instagram', 'tiktok'));
