-- Longer history, more numbers per post, posts made outside Glacier, tags and covers.

alter table accounts
  -- The oldest day asked for so far, so a new account's history loads in pieces. Null before the first piece.
  add column backfilled_to date;

-- One reading a day. The platforms only say what the total is now.
create table follower_daily (
  integration_id text not null,
  day date not null,
  followers bigint not null,
  primary key (integration_id, day)
);
insert into follower_daily select id, (followers_at at time zone 'America/Los_Angeles')::date, followers
  from accounts where followers is not null and followers_at is not null;

alter table facebook_daily add column reach bigint;
alter table instagram_daily add column reach bigint;

-- The same columns in the same order on all three: the dashboard reads them as one table. Null means the platform gave no number.
do $$
declare
  t text;
begin
  foreach t in array array['youtube_videos', 'facebook_videos', 'instagram_videos'] loop
    execute format('alter table %I
      add column shares bigint, add column saves bigint, add column reach bigint,
      -- New followers from this post.
      add column follows bigint,
      add column watch_seconds bigint, add column average_seconds real,
      -- 0 to 100, and above for videos people replay.
      add column average_percent real,
      -- Views that left in the first 3 seconds, 0 to 100.
      add column skip_percent real,
      -- Share still watching, 0 to 1 and above for replays, at equal steps from start to end.
      add column retention real[],
      add column details_at timestamptz', t);
  end loop;
end
$$;

-- Videos posted without Glacier. Kept apart from posts, so the publisher can never act on one. The counters above use `id` as post_id.
-- A video Glacier posted can be listed here for a moment; readers leave out any whose video_id is on one of its posts.
create table native_posts (
  -- integration_id:video_id
  id text primary key,
  integration_id text not null,
  video_id text not null,
  title text not null default '',
  url text,
  -- Instagram's stop working after a while, so each listing replaces them.
  thumbnail_url text,
  published_at timestamptz not null,
  listed_at timestamptz not null default now(),
  unique (integration_id, video_id)
);
create index native_posts_recent on native_posts (integration_id, published_at desc);

-- Who follows or watches an account. Replaced as a whole.
create table audience (
  integration_id text not null,
  kind text not null check (kind in ('age', 'gender', 'country')),
  key text not null,
  percent real not null,
  synced_at timestamptz not null default now(),
  primary key (integration_id, kind, key)
);

create table tags (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null default current_workspace() references workspaces on delete cascade,
  name text not null check (name = btrim(name) and length(name) between 1 and 40),
  -- One of the dashboard's chart colors.
  color int not null default 1 check (color between 1 and 6),
  created_at timestamptz not null default now()
);
create unique index tags_name on tags (workspace_id, lower(name));
create table post_tags (
  post_id text not null references posts on update cascade on delete cascade,
  tag_id uuid not null references tags on delete cascade,
  primary key (post_id, tag_id)
);
create index post_tags_tag on post_tags (tag_id);

alter table posts
  -- A JPEG for YouTube and Facebook. Instagram takes the moment in the video instead when there is one.
  add column cover_url text,
  add column cover_ms int check (cover_ms >= 0);
-- Covers are uploads too, so they count as storage and are swept the same way.
alter table manual_uploads add column kind text not null default 'video' check (kind in ('video', 'cover'));

do $$
declare
  rule record;
begin
  for rule in select * from (values
    ('follower_daily', 'select', 'integration_id in (select id from accounts)'),
    ('native_posts', 'select', 'integration_id in (select id from accounts)'),
    ('audience', 'select', 'integration_id in (select id from accounts)'),
    ('tags', 'select, insert, update, delete', 'workspace_id = current_workspace()'),
    ('post_tags', 'select, insert, delete', 'post_id in (select id from posts) and tag_id in (select id from tags)')
  ) rules (name, privileges, condition)
  loop
    execute format('alter table %I enable row level security', rule.name);
    execute format('grant %s on %I to glacier_app', rule.privileges, rule.name);
    execute format('create policy workspace on %I to glacier_app using (%s)', rule.name, rule.condition);
  end loop;
end
$$;

-- The demo. More than a year of days, so every comparison has something to show.
create or replace view demo.daily as
  select a.id as integration_id, a.platform, d.day, v.views::bigint as views, (v.views * demo.noise('l' || a.id || d.day, 0.035, 0.06))::bigint as likes,
    (v.views * demo.noise('c' || a.id || d.day, 0.002, 0.005))::bigint as comments, (v.views * 0.006)::bigint as shares,
    (v.views * demo.noise('f' || a.id || d.day, 0.002, 0.005))::bigint as gained, (v.views * 0.0004)::bigint as lost
  from demo.accounts a cross join generate_series(0, 430) age
  cross join lateral (select (now() at time zone 'UTC')::date - age as day) d
  cross join lateral (select a.daily * exp(-0.007 * age) * demo.noise(a.id || d.day, 0.65, 1.4)
    * case when age = 0 then extract(epoch from (now() at time zone 'UTC')::time) / 86400 else 1 end as views) v;
create or replace view demo.facebook_daily as
  select integration_id, day, views, likes, gained as followers, now() - interval '20 minutes' as synced_at, (views * 0.71)::bigint as reach
  from demo.daily where platform = 'facebook';
create or replace view demo.instagram_daily as
  select integration_id, day, views, likes, comments, gained as followers, now() - interval '20 minutes' as synced_at, (views * 0.78)::bigint as reach
  from demo.daily where platform = 'instagram';

create view demo.follower_daily as
  select d.integration_id, d.day, (a.followers - coalesce(sum(d.gained - d.lost) over (partition by d.integration_id order by d.day desc
    rows between unbounded preceding and 1 preceding), 0))::bigint as followers
  from demo.daily d join demo.accounts a on a.id = d.integration_id where d.day > (now() at time zone 'UTC')::date - 180;

-- Posted before the clips below, straight on the platforms. The evening ones did better, so there is a best time to find.
create view demo.native_posts as
  select a.id || ':native-' || n.i as id, a.id as integration_id, 'native-' || n.i as video_id, n.title, null::text as url, null::text as thumbnail_url,
    (((now() at time zone 'America/New_York')::date - n.days) + make_interval(hours => n.hour, mins => 5)) at time zone 'America/New_York' as published_at,
    now() - interval '20 minutes' as listed_at
  from demo.accounts a join (values
    (1, 'bouldering', 9, 19, 'Three warm-ups before you touch the wall'), (2, 'bouldering', 16, 12, 'Heel hook or toe hook?'),
    (3, 'bouldering', 23, 19, 'Why your forearms give up first'), (4, 'bouldering', 31, 8, 'Chalk does less than you think'),
    (5, 'bouldering', 38, 19, 'Read the route before you leave the mat'), (6, 'bouldering', 47, 12, 'How to fall without fear'),
    (7, 'bouldering', 58, 8, 'Slopers: trust the friction'), (8, 'bouldering', 72, 19, 'One drill for better balance'),
    (9, 'pickleball', 8, 20, 'The third shot drop, slowly'), (10, 'pickleball', 14, 12, 'Stop backing up on the return'),
    (11, 'pickleball', 22, 20, 'Where to stand when your partner serves'), (12, 'pickleball', 30, 9, 'Soft hands win the kitchen'),
    (13, 'pickleball', 39, 20, 'Call the middle ball early'), (14, 'pickleball', 46, 12, 'A return that buys you time'),
    (15, 'pickleball', 57, 9, 'Two grips, one paddle'), (16, 'pickleball', 70, 20, 'When to speed it up')
  ) n(i, niche, days, hour, title) on n.niche = a.niche;

do $$
declare
  p text;
begin
  foreach p in array array['youtube', 'facebook', 'instagram'] loop
    execute format($view$create or replace view demo.%1$I as
      select s.post_id, s.integration_id, s.video_id, s.published_at, s.checked_at, s.views, s.likes, s.comments,
        (s.views * demo.noise('s' || s.post_id, 0.004, 0.012))::bigint as shares,
        case when s.platform = 'instagram' then (s.views * demo.noise('v' || s.post_id, 0.006, 0.02))::bigint end as saves,
        case when s.platform <> 'youtube' then (s.views * demo.noise('r' || s.post_id, 0.68, 0.86))::bigint end as reach,
        case when s.platform <> 'instagram' then (s.views * demo.noise('f' || s.post_id, 0.001, 0.004))::bigint end as follows,
        (s.views * w.kept * s.duration)::bigint as watch_seconds, (w.kept * s.duration)::real as average_seconds,
        case when s.platform = 'youtube' then (100 * w.kept)::real end as average_percent,
        case when s.platform = 'instagram' then demo.noise('k' || s.post_id, 18, 42)::real end as skip_percent,
        case when s.platform <> 'instagram' then (select array_agg(greatest(0.08, 1.02 * exp(-2.2 * (1 - w.kept) * i / 40.0) + demo.noise(s.post_id || i, -0.02, 0.02))::real order by i)
          from generate_series(0, 39) i) end as retention,
        s.checked_at as details_at
      from (
        select s.*, c.duration from demo.post_stats s join demo.calendar_posts p on p.id = s.post_id join demo.clips c on c.slug = p.slug
        union all
        select n.id, n.integration_id, a.platform, n.video_id, n.published_at, n.listed_at, v.views, (v.views * demo.noise('l' || n.id, 0.035, 0.07))::bigint,
          (v.views * demo.noise('c' || n.id, 0.002, 0.006))::bigint, demo.noise('d' || n.video_id, 24, 48)
        from demo.native_posts n join demo.accounts a on a.id = n.integration_id cross join lateral (select (a.daily * demo.noise(n.id, 1.1, 2.4)
          * case when extract(hour from n.published_at at time zone 'America/New_York') >= 18 then 1.6 else 1 end)::bigint as views) v
      ) s cross join lateral (select demo.noise('w' || s.post_id, 0.42, 0.78) as kept) w
      where s.platform = %2$L$view$, p || '_videos', p);
  end loop;
end
$$;

create view demo.audience as
  select a.id as integration_id, v.kind, v.key, v.percent::real as percent, now() - interval '3 hours' as synced_at
  from demo.accounts a cross join (values
    ('age', '13-17', 4.0), ('age', '18-24', 27.0), ('age', '25-34', 38.0), ('age', '35-44', 18.0), ('age', '45-54', 9.0), ('age', '55-64', 3.0), ('age', '65+', 1.0),
    ('gender', 'male', 61.0), ('gender', 'female', 39.0),
    ('country', 'US', 52.0), ('country', 'GB', 11.0), ('country', 'CA', 9.0), ('country', 'AU', 6.0), ('country', 'DE', 5.0)
  ) v(kind, key, percent) where a.platform <> 'facebook';

create view demo.tags as
  select demo.id('tag:' || name) as id, null::uuid as workspace_id, name, color, now() - interval '60 days' as created_at
  from (values ('Mistake', 1), ('Rules', 3), ('Technique', 2)) t(name, color);
create view demo.post_tags as
  select p.id as post_id, demo.id('tag:' || t.name) as tag_id from demo.calendar_posts p join (values
    ('back-flag', 'Technique'), ('straight-arm-rest', 'Mistake'), ('quiet-feet', 'Technique'), ('deadpoint', 'Technique'), ('dyno-launch-direction', 'Mistake'),
    ('erne-kitchen-jump', 'Rules'), ('partner-kitchen-fault', 'Rules'), ('serve-baseline-foot', 'Rules'), ('around-the-post', 'Technique'), ('crosscourt-dink-clearance', 'Mistake')
  ) t(slug, name) on t.slug = p.slug;
grant select on demo.follower_daily, demo.native_posts, demo.audience, demo.tags, demo.post_tags to public;
