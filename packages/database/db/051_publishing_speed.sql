-- Drafts and failed posts are counted on every visit to Publishing, and are few among everything already out.
create index posts_waiting on posts (workspace_id, state, publish_at) where state in ('draft', 'failed');

-- Reading a tag used to list every post of the workspace first. Both sides are still checked when one is added, so a tag of
-- this workspace can only be on its own posts.
drop policy workspace on post_tags;
create policy workspace on post_tags to glacier_app using (tag_id in (select id from tags));
create policy own_post on post_tags as restrictive for insert to glacier_app with check (post_id in (select id from posts));
