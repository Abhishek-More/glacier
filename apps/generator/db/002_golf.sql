insert into niches (slug, name, voice) values ('golf', 'Golf', 'am_michael');

insert into tips (niche_id, slug, mistake, fix, why, source_url, visuals, status)
select id,
  'slice-face-to-path',
  'Rebuilding the whole swing to cure a slice.',
  'Read the start direction. A ball that starts left and curves right points to an out-to-in path; a ball that starts right and keeps curving right points to an open clubface. Fix the face-to-path gap that matches.',
  'With centered contact the ball curves toward the face angle and away from the club path. Trackman measures a tour driver (275-yard carry) with the face 5 degrees open to the path curving about 44 yards right.',
  'https://www.trackman.com/blog/face-to-path',
  '{ball_flight,club_path,clubface}',
  'approved'
from niches where slug = 'golf';
