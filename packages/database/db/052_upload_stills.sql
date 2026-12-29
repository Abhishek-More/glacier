-- A small picture of an uploaded video, made in the browser that uploaded it. It is deleted with the video, and its bytes count in
-- `size`. Null for covers, for uploads from before this, and when that browser couldn't play the file.
alter table manual_uploads add column still_url text;

-- Publishing looks these up by the file of each post it shows.
create index manual_uploads_path on manual_uploads (path);
