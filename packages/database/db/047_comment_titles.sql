-- What the inbox calls the post a comment is on, for posts that didn't come from a video in the library.

alter table comments
  add column post_title text,
  -- The video Glacier posted. Null for a post made without it.
  add column post_preview text;

create or replace view demo.comments as
  select demo.id('comment:' || v.n) as id, demo.id(a.id) as channel_id, 'demo-' || v.slug || '-' || v.platform as post_id, demo.id('video:' || v.slug) as video_id,
    'demo-' || v.n as external_id, v.body, now() - v.age as occurred_at, v.state, v.response, false as manual, v.error,
    now() - v.age + interval '2 minutes' as updated_at, 'demo-' || v.thread as thread_id, null::text as reply_id,
    null::text as post_title, null::text as post_preview
  from demo.viewer_comments v join demo.clips c using (slug) join demo.accounts a on a.niche = c.niche and a.platform = v.platform;

-- Earlier migrations add the brands Glacier's own videos were made for. An install that never made a video has no use for them,
-- so they go unless someone started using one. Their topics and products go with them.
delete from niches n using workspaces w
  where w.id = n.workspace_id and w.studio and not exists (select from videos) and not exists (select from script_requests)
    and (n.slug, n.name, coalesce(n.brand_name, '')) in (('golf', 'Golf', ''), ('bouldering', 'Bouldering', ''), ('beauty', 'Beauty', 'Glow Theory'), ('pickleball', 'Pickleball', 'Paddle IQ'))
    and n.default_caption = '' and n.hashtags = '' and n.publish_times = '{}'
    and not exists (select from channels where niche_id = n.id) and not exists (select from comment_templates where niche_id = n.id);
