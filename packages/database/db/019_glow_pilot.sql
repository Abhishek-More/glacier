-- The local timer must not take over cloud slots, even after the seven-day trial ends.
alter table niches add column cloud_pilot_start date
  check (cloud_pilot_start is null or (slug = 'beauty' and approval_required));

alter table generation_usage drop constraint generation_usage_provider_check,
  add constraint generation_usage_provider_check check (provider in ('claude','codex','openai','elevenlabs','kokoro','render'));
