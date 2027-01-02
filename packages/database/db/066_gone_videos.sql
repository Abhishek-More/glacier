-- Videos the platform confirmed are deleted. Analytics leaves them out. The three tables keep the same columns in the same order.
alter table youtube_videos add column gone boolean not null default false;
alter table facebook_videos add column gone boolean not null default false;
alter table instagram_videos add column gone boolean not null default false;

do $$
declare
  t text;
begin
  foreach t in array array['youtube_videos', 'facebook_videos', 'instagram_videos'] loop
    execute format('create or replace view demo.%I as select v.*, false as gone from (%s) v', t, rtrim(pg_get_viewdef(format('demo.%I', t)::regclass), ';'));
  end loop;
end
$$;
