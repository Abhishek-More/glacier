-- Replies under a comment, and our own side of each conversation.

-- The top comment of the thread this one is in. Null for a comment on the post itself.
alter table comments add column thread_id text;
create index comments_thread on comments (channel_id, thread_id) where thread_id is not null;

-- Two states only we write: 'sent' went out through Glacier, 'own' was written on the platform. Neither is ever answered.
alter table comments drop constraint comments_state_check, add constraint comments_state_check check (state in
  ('pending','review','quarantined','ready','shadow','sending','replied','ignored','failed','unknown','sent','own'));

-- A comment can be answered again, so what went out needs a row of its own. `response` is only the latest reply.
insert into comments (channel_id, post_id, video_id, external_id, thread_id, author_id, body, occurred_at, state, created_at, updated_at)
  select c.channel_id, c.post_id, c.video_id, c.reply_id, c.external_id, s.account_id, c.response, c.updated_at, 'sent', c.updated_at, c.updated_at
  from comments c join comment_settings s on s.channel_id = c.channel_id
  where c.state = 'replied' and c.reply_id is not null and c.response is not null
  on conflict do nothing;

-- Sample data: one conversation that goes on after our reply.
alter table demo.viewer_comments add column thread int;
insert into demo.viewer_comments (n, slug, platform, age, state, body, thread) values
  (15, 'straight-arm-rest', 'youtube', '57 minutes', 'sent', 'Glad it helped. Send it.', 3),
  (16, 'straight-arm-rest', 'youtube', '25 minutes', 'review', 'How long should I rest before the next try?', 3);
create or replace view demo.comments as
  select demo.id('comment:' || v.n) as id, demo.id(a.id) as channel_id, 'demo-' || v.slug || '-' || v.platform as post_id, demo.id('video:' || v.slug) as video_id,
    'demo-' || v.n as external_id, v.body, now() - v.age as occurred_at, v.state, v.response, false as manual, v.error,
    now() - v.age + interval '2 minutes' as updated_at, 'demo-' || v.thread as thread_id, null::text as reply_id
  from demo.viewer_comments v join demo.clips c using (slug) join demo.accounts a on a.niche = c.niche and a.platform = v.platform;
