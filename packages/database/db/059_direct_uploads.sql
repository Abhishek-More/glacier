-- Bind each reservation to the server-selected object key and multipart session.
alter table upload_staging add column multipart_id text, add column object_key text,
  add constraint multipart_pair check ((multipart_id is null) = (object_key is null));
