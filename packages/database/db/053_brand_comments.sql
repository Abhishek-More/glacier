-- Comment settings are now chosen once for a brand and are the same on all of its channels. Each channel keeps its own row:
-- when it was turned on decides which comments it may answer. Channels that differ today stay as they are until someone saves.

-- Pausing a brand's replies is now the same as turning off its automatic ones. niches.status is no longer read.
update comment_settings s set replies_enabled = false, replies_since = null, updated_at = now()
  from channels c join niches n on n.id = c.niche_id where c.id = s.channel_id and n.status = 'paused' and s.replies_enabled;

-- Offers made before this name settings that are gone.
update chat_changes set state = 'replaced', decided_at = now() where state in ('waiting', 'failed') and action->>'type' = 'brand';

create or replace view demo.comment_settings as
  select demo.id(id) as channel_id, 'demo-' || platform || '-' || niche as account_id, 'live' as mode, true as first_enabled, true as replies_enabled,
    30 as daily_limit, now() - interval '40 days' as enabled_at, now() - interval '40 days' as first_since, now() - interval '40 days' as replies_since,
    now() - interval '4 minutes' as last_poll_at, null::text as error
  from demo.accounts;
