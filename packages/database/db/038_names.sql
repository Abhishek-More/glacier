-- Names left over from the scheduler Glacier used before its own queue. Policies, grants and views follow a renamed column.

alter table channels rename column postiz_integration_id to integration_id;
alter table channels rename constraint channels_postiz_integration_id_key to channels_integration_id_key;
alter table videos rename column postiz_post_ids to post_ids;
alter table videos drop column postiz_media_id;
-- Only told imported sign-ins apart from ones made in Glacier.
alter table accounts drop column imported_at;

alter view demo.channels rename column postiz_integration_id to integration_id;
alter view demo.videos rename column postiz_post_ids to post_ids;
alter view demo.videos rename column postiz_media_id to media_id;
alter view demo.postiz_posts rename to calendar_posts;
