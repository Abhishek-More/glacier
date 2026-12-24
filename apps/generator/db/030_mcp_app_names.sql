-- What the app called itself when it was allowed. Any app can ask now, not only Claude and ChatGPT.
alter table mcp_connections add column name text not null default '';
