-- The demo shows Crux Lab and Paddle IQ only.
delete from demo.niches where slug = 'beauty';
delete from demo.accounts where niche = 'beauty';
delete from demo.clips where niche = 'beauty';
delete from demo.tips where niche_id = demo.id('beauty');
delete from demo.comment_templates where niche_id = demo.id('beauty');

update demo.niches set publish_times = '{23:00}', approval_required = true where slug = 'pickleball';
-- Two posts today, one either side of the afternoon, with history before and a queue after.
update demo.clips c set day = d.day from (values
  ('back-flag', -5), ('erne-kitchen-jump', -4), ('straight-arm-rest', -3), ('partner-kitchen-fault', -2), ('deadpoint', -1),
  ('quiet-feet', 0), ('around-the-post', 0), ('dyno-launch-direction', 1), ('serve-baseline-foot', 2), ('crosscourt-dink-clearance', 3)
) d(slug, day) where c.slug = d.slug;

create or replace view demo.postiz_posts as
  select 'demo-' || r.slug || '-' || a.platform as id, r.slug, a.id as integration_id, a.platform, n.brand_name as name,
    r.script->>'caption' as content, r.slot as publish_at,
    case when r.slug = 'crosscourt-dink-clearance' then 'DRAFT' when r.slot > now() then 'QUEUE'
      when r.slug = 'deadpoint' and a.platform = 'instagram' then 'ERROR' else 'PUBLISHED' end as state,
    -- Opens the clip itself; the path marks it as a video for the dashboard's native counters.
    r.preview_url || '#/reel/' as release_url
  from demo.runs r join demo.clips c using (slug) join demo.accounts a on a.niche = c.niche join demo.niches n on n.slug = c.niche
  where r.slot is not null;

create or replace view demo.videos as
  select demo.id('video:' || r.slug) as id, demo.id('tip:' || r.slug) as tip_id,
    case when r.slug = 'crosscourt-dink-clearance' then 'drafted' else r.state end as status,
    coalesce((select array_agg(p.id order by p.id) from demo.postiz_posts p where p.slug = r.slug), '{}') as postiz_post_ids,
    r.error, r.created_at, case when r.state = 'generating' then now() - interval '5 seconds' else r.created_at + r.until + interval '8 s' end as updated_at,
    r.script, (select s.name from demo.steps s where s.at = r.until) as stage,
    case when r.state = 'generating' then case when r.until > interval '0 s' then 64 end when r.state <> 'failed' then 100 end as progress,
    (select jsonb_agg(jsonb_build_object('name', s.name, 'at', r.created_at + s.at) order by s.at) from demo.steps s where s.at <= r.until) as stages,
    r.duration as duration_seconds, r.preview_url, case when r.script is not null then r.created_at + interval '330 s' end as rendered_at,
    case when r.slot is not null then t.niche_id end as pipeline_niche_id, r.slot as scheduled_at,
    case when r.preview_url is not null then 'demo-' || r.slug end as postiz_media_id,
    case when r.slot is not null then r.created_at + interval '352 s' end as submission_started_at,
    null::uuid as distribution_lease, null::jsonb as narration, null::timestamptz as preview_requested_at, null::text as preview_error
  from demo.runs r join demo.tips t on t.id = demo.id('tip:' || r.slug);

insert into demo.tips (id, niche_id, slug, mistake, fix, why, source_url, status) values
  (demo.id('tip:net-cord-serve'), demo.id('pickleball'), 'net-cord-serve', 'Calling a let when a serve clips the net.',
    'Play it. If it clears the kitchen and lands in the correct service court, it is a live serve.', '', '', 'approved');
create or replace view demo.script_requests as
  select demo.id('script:' || s.slug) as id, demo.id('tip:' || s.slug) as tip_id, s.brief, now() - s.age as created_at,
    now() - s.age + interval '2 seconds' as started_at, coalesce(s.narration, c.script) as narration, null::text as error,
    case when c.slug is not null then demo.id('video:' || c.slug) end as video_id
  from (values
    ('net-cord-serve', 'You are already walking back to the baseline.', interval '25 minutes', '{
      "title": "That Net Serve Was Live the Whole Time",
      "hook": "You called a let. Nobody else did.",
      "caption": "A serve that clips the net and lands in the correct service court is live. Stay ready and play it.\n\n#Pickleball #PickleballRules #PaddleIQ",
      "beats": [
        {"narration": "The serve clips the net, drops on your side, and you raise one confident hand.", "shotHint": "Ball trickles over the tape while blue holds up a hand like a referee."},
        {"narration": "Let, you announce. You are already walking away.", "shotHint": "Blue strolls to the baseline. The ball bounces behind him."},
        {"narration": "Your opponent is not walking. Your opponent is counting the point.", "shotHint": "Orange stands still and points at the ball."},
        {"narration": "If it clears the kitchen and lands in the right box, that serve is live. Clipping the net changes nothing.", "shotHint": "Replay: the ball touches the tape and lands past the kitchen line."},
        {"narration": "So stay low and play it, however rude it looks coming over.", "shotHint": "Blue steps in and returns the next net-cord serve."},
        {"narration": "Next time, keep your hand down. You are going to need it for the paddle.", "shotHint": "Blue lowers the hand, slowly, and grips the paddle."}
      ]}'::jsonb),
    ('bat-hang-mechanics', '', interval '7 hours', null)
  ) s(slug, brief, age, narration) left join demo.clips c using (slug);

-- Every comment is younger than the clip it sits on, whatever the time of day.
delete from demo.viewer_comments;
insert into demo.viewer_comments values
  (1, 'deadpoint', 'youtube', '12 minutes', 'review', 'Does this work the same on an overhang, or only on vertical?', null, null),
  (2, 'partner-kitchen-fault', 'instagram', '38 minutes', 'review', 'What if I let go of the shirt before I hit it?', null, null),
  (3, 'straight-arm-rest', 'youtube', '1 hour', 'replied', 'Nobody told me this. Thank you.', 'Glad it helped. Send it.', null),
  (4, 'back-flag', 'instagram', '2 hours', 'replied', 'Tried this at the gym tonight and finally stopped barn dooring', 'Appreciate it. Tell us how the next session goes.', null),
  (5, 'partner-kitchen-fault', 'youtube', '3 hours', 'replied', 'Where does the rulebook say that?', 'It is in the official USA Pickleball rulebook, free on their site.', null),
  (6, 'straight-arm-rest', 'instagram', '5 hours', 'review', 'Should my shoulder feel this or am I doing it wrong?', null, null),
  (7, 'deadpoint', 'youtube', '7 hours', 'ready', 'Can a total beginner try this?', 'Yes. Start low on an easy climb with good holds and a clear landing.', null),
  (8, 'erne-kitchen-jump', 'youtube', '9 hours', 'quarantined', 'check my profile for free paddles', null, null),
  (9, 'straight-arm-rest', 'facebook', '11 hours', 'shadow', 'Great explanation', 'Appreciate it. Tell us how the next session goes.', null),
  (10, 'erne-kitchen-jump', 'instagram', '14 hours', 'replied', 'I have been calling this wrong for two years', 'See you at the kitchen line.', null),
  (11, 'partner-kitchen-fault', 'youtube', '18 hours', 'unknown', 'My partner owes me an apology', 'See you at the kitchen line.', null),
  (12, 'back-flag', 'youtube', '21 hours', 'failed', 'Love these', 'Glad it helped. Send it.', 'YouTube rejected the reply: comments are turned off.'),
  (13, 'back-flag', 'instagram', '27 hours', 'ignored', 'first', null, null),
  (14, 'erne-kitchen-jump', 'youtube', '30 hours', 'replied', 'So the jump is legal but the landing is not?', 'It is in the official USA Pickleball rulebook, free on their site.', null);
