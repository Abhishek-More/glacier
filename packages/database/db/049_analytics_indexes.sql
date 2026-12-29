-- Telling a video posted without Glacier from one it posted looks this up for every listed video.
create index posts_release on posts (account_id, release_id) where release_id is not null;

-- One account's counters, without reading everyone's.
create index youtube_videos_account on youtube_videos (integration_id, published_at desc);
create index facebook_videos_account on facebook_videos (integration_id, published_at desc);
create index instagram_videos_account on instagram_videos (integration_id, published_at desc);
