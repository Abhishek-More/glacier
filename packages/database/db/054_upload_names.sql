-- What the file was called, so someone can say which upload they mean in an AI app. Null for uploads from before this.
alter table manual_uploads add column name text;
