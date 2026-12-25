-- The comment job no longer runs in one long-lived process, so what that remembered between runs is kept here.

-- When every post from the last 30 days was last checked for comments, not only the newest.
alter table comment_settings add column last_full_at timestamptz;
-- The model had no reply to suggest, so don't ask again.
alter table comments add column no_suggestion boolean not null default false;
