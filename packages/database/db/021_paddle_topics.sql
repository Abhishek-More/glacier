-- Paddle IQ rule tips for the cloud pilot, checked against the official USA Pickleball rulebook.
insert into niches (slug, name, brand_name, voice)
values ('pickleball', 'Pickleball', 'Paddle IQ', 'am_fenrir')
on conflict (slug) do nothing;

insert into tips (niche_id, slug, mistake, fix, why, source_url, visuals)
select n.id, t.slug, t.mistake, t.fix, t.why, 'https://usapickleball.org/docs/rules/USAP-Official-Rulebook.pdf', t.visuals
from niches n cross join (values
  ('backspin-comeback',
    'Giving up on a ball that bounces on your side and spins back over the net.',
    'Chase it. Once it fully crosses back, reach over the net or go around the post and hit it before it lands.',
    'It bounced on your side, so it is still your ball. If it lands untouched on the other side, you lose the rally.',
    array[
      'spin: Rival''s backspin lands on blue''s side, then spins back over the net while blue watches. Blue loses the rally',
      'ready: Blue settles back in ready position, assuming a ball heading home is the rival''s problem',
      'smug: Blue celebrates as the ball drifts back toward the rival',
      'reach: The only limit: reaching across before the ball fully crosses back is a fault, like this',
      'winner: Chase it next time. Hit it before it lands and blue keeps the point alive',
      'protest: Rival protests, but the rulebook lets blue reach over once the ball is back'
    ]),
  ('body-shot-fault',
    'Letting a ball that is flying out hit your body.',
    'Get out of the way and let it land. Only your paddle, or your paddle hand below the wrist, may touch the ball.',
    'A ball that hits you or your clothes is your fault, even if it was going out and even if you are standing out of bounds.',
    array[
      'body: Rival''s drive hits blue in the chest before it bounces. Blue loses the point',
      'ready: Blue stands tall as a hard drive rises toward the shirt',
      'protest: Rival points: it touched blue first, so it''s blue''s fault even if it was going out',
      'hand: Only the paddle, or the paddle hand below the wrist, can touch the ball',
      'out: Blue ducks aside. The same drive lands just outside the sideline and blue wins',
      'smug: Blue celebrates a free point earned by doing nothing'
    ]),
  ('double-bounce-fault',
    'Letting a deep ball bounce a second time before you hit it.',
    'Move early and hit it after one bounce, or volley it from behind the kitchen line.',
    'After one bounce on your side you must return it. A second bounce is your fault, even if your scoop lands for a winner.',
    array[
      'bounce: Ball bounces twice beside blue before blue scoops it. The point is already over',
      'long: Rival''s deep drive lands on blue''s baseline and kicks away',
      'protest: Rival signals two bounces as blue''s scoop sails back in',
      'ready: One bounce max on your side. Blue sets early, paddle out, before the second can come',
      'volley: Or take it out of the air from behind the kitchen line, no bounce needed',
      'winner: Same ball, hit after one bounce, becomes blue''s clean winner'
    ]),
  ('double-hit-legal',
    'Conceding the point when the ball hits your paddle twice.',
    'Play on if it happened in one continuous swing in one direction. Never stop and push the ball again.',
    'A ball may touch the paddle more than once during one continuous, single-direction stroke by one player.',
    array[
      'double: Ball rattles off blue''s paddle twice in one swing and still flies back in. Rally on',
      'volley: Blue punches a fast volley from behind the kitchen line',
      'protest: Rival yells double hit and stops playing',
      'winner: One swing, one direction, one player: legal. Blue''s ball lands for a winner',
      'ready: The fix: swing through in one motion, never pause and push again',
      'smug: Blue celebrates while the rival keeps arguing'
    ]),
  ('drop-serve-bounces',
    'Thinking a drop serve has to be hit on the first bounce.',
    'Drop it from a natural height without throwing or spinning it, let it bounce as often as you like, then serve.',
    'Drop serves have no limit on bounces or where they land before you hit. The volley serve''s arc and waist rules do not apply.',
    array[
      'drop: Blue drops the ball, lets it bounce, then swings. Legal serve, rival stunned',
      'serve: The serve clears the kitchen diagonally into the correct box',
      'protest: Rival claims a drop serve gets only one bounce',
      'ready: Release from natural height, no throw, no hand spin. Then any bounces, anywhere',
      'return: Rival has to return it. The return bounces on blue''s side and the rally is on',
      'winner: Blue finishes the point with a clean winner'
    ]),
  ('feet-reset',
    'Volleying right after leaving the kitchen with one foot still in it or on the line.',
    'After you touch the kitchen, plant both feet completely behind the line before you volley.',
    'Once you contact the kitchen, both feet must touch the ground fully outside it before your next volley. One foot out is not enough.',
    array[
      'toe: Blue volleys the next ball with a toe still on the kitchen line. Fault',
      'dink: Rewind. Blue steps into the kitchen to dig out a short bounced ball',
      'protest: Rival calls a fault on blue''s winning volley: blue''s foot never left the kitchen',
      'reset: The rule: both feet re-plant completely behind the kitchen line first',
      'volley: Now blue''s volley from behind the line is legal',
      'winner: The legal volley lands for a clean winner'
    ]),
  ('kitchen-airspace',
    'Backing off a volley because the ball is above the kitchen.',
    'Keep both feet behind the kitchen line and volley it. Your paddle can reach out over the zone.',
    'The kitchen is a flat area on the ground, not airspace. A volley faults only if you, or anything touching you, contacts the zone.',
    array[
      'volley: Blue volleys a ball floating over the kitchen with both feet behind the line. Legal winner',
      'ready: Blue plants both feet behind the line as a floater drifts over the kitchen',
      'protest: Rival claims the ball was in the kitchen',
      'toe: The kitchen is the ground. A foot on it while volleying, like this, is the fault',
      'winner: Feet out, paddle reaching over the zone: blue''s volley wins clean',
      'smug: Blue celebrates from behind the line'
    ]),
  ('kitchen-dink-legal',
    'Thinking you can never stand in the kitchen.',
    'Step in to play any ball that has bounced. Get both feet back out before you volley.',
    'The non-volley zone only bans volleys. You may stand in it at any time and hit a ball after it bounces.',
    array[
      'dink: Blue stands inside the kitchen and flicks a bounced ball for a winner',
      'ready: Blue waits inside the kitchen and lets the short ball bounce first',
      'protest: Rival yells kitchen at blue''s legal shot',
      'momentum: The real fault: volleying and stumbling into the kitchen, like this',
      'reset: Before the next volley, blue gets both feet fully behind the line',
      'winner: Blue''s next volley from outside the kitchen wins clean'
    ]),
  ('kitchen-line-toe',
    'Volleying with your toes on the kitchen line.',
    'Set your feet just behind the line before you volley.',
    'The kitchen line is part of the kitchen. Touching it during a volley is a fault, even if the volley is a winner.',
    array[
      'toe: Blue''s volley winner, with a toe resting on the kitchen line. Fault, point lost',
      'winner: The volley itself lands clean in the rival''s court',
      'protest: Rival points at blue''s toe on the paint',
      'line: On a sideline, paint is in. The kitchen line belongs to the kitchen',
      'volley: Blue sets feet an inch behind the line and volleys legally',
      'ready: Blue checks the gap behind the line before every volley'
    ]),
  ('momentum-fault',
    'Hitting a volley winner, then stumbling into the kitchen.',
    'Stay balanced after the volley and stop your momentum before any foot touches the kitchen.',
    'If your volley''s momentum carries you into the kitchen, it is a fault, even after the ball is dead.',
    array[
      'momentum: Blue''s volley wins, then blue staggers into the kitchen. Point lost',
      'winner: Rewind: blue''s lunging volley lands for a clean winner',
      'smug: Blue celebrates mid-stumble, unaware',
      'protest: Rival points: momentum fault, even though the ball was already dead',
      'volley: Shorter swing, feet set behind the line, balance held',
      'ready: Blue stays behind the line until all momentum stops'
    ]),
  ('net-cord-serve',
    'Calling a let when a serve clips the net.',
    'Play it. If it clears the kitchen and lands in the correct service court, it is a live serve.',
    'A serve may touch the net on its way over. It still has to clear the kitchen and land in the correct service court.',
    array[
      'tape: Blue''s serve clips the net tape and drops in past the kitchen. Rival stops play and loses the point',
      'serve: Blue''s next serve clears the net diagonally into the correct box',
      'protest: Rival demands a let',
      'short: Contrast the net clip with a serve landing on the kitchen line. This one is a fault',
      'return: Correct play: let it bounce and return it. The rally goes on',
      'ready: Blue resets, ready for the next net-cord serve'
    ]),
  ('net-touch-fault',
    'Touching the net right after hitting a winner.',
    'Stay off the net with your body, paddle and clothes until the rally is over.',
    'Touching the net or posts while the ball is live is a fault. Your winner stays live until the rally actually ends.',
    array[
      'net: Blue''s follow-through brushes the net while the winner is still live. Blue loses the point',
      'winner: Blue rips a put-away that lands in',
      'smug: Blue celebrates and drifts into the net',
      'protest: Rival points: the ball wasn''t dead yet, so the net touch is a fault',
      'ready: Blue holds position, paddle up, until the ball is dead',
      'volley: Next put-away, blue stays off the net and keeps the point'
    ]),
  ('out-needs-space',
    'Calling a deep ball out without clearly seeing it land out.',
    'Only call it out if you see clear space between the ball and the line. Otherwise play it as in.',
    'A ball touching the line is in, and any ball you cannot promptly call out must be treated as in. Doubt goes to your opponent.',
    array[
      'long: Rival''s deep ball touches blue''s baseline as blue lets it go. Blue loses the rally',
      'ready: Blue stands frozen, betting a deep ball is out',
      'protest: Rival points at the baseline: it touched the paint',
      'out: Clear space between ball and line, like this, is the only out call',
      'line: Can''t see space? Treat it as in and play it, sidelines included',
      'winner: Blue plays the close one and wins the rally'
    ]),
  ('paddle-hand-legal',
    'Giving up the point when the ball hits your paddle hand.',
    'Keep playing. A ball off your hand below the wrist while it holds the paddle counts as a paddle hit.',
    'Your paddle hand below the wrist counts as part of the paddle. Your forearm, other hand or shirt does not.',
    array[
      'hand: Ball ricochets off blue''s paddle fingers and flies back in. Rally on',
      'winner: Blue''s finger shot drops in for a winner',
      'protest: Rival claims it hit blue''s hand, so it''s a fault',
      'body: Above the wrist or on the shirt is a fault, like this',
      'ready: Hand on the grip, below the wrist, is paddle. Keep playing',
      'smug: Blue celebrates the knuckle winner'
    ]),
  ('post-serve-fault',
    'Serving so wide that the ball clips the net post.',
    'Aim inside the posts. A serve that touches the post is a fault, even if it lands in.',
    'A serve must not touch the net post or any net support. Only the net and its top cord between the posts are in play.',
    array[
      'post: Blue''s wide serve clangs off the net post and bounces back. Fault',
      'ready: Blue sets up wide at the baseline to angle the serve',
      'protest: Rival points: the serve hit the post, so it''s lost',
      'tape: The net tape between the posts is fine. This clip lands in and counts',
      'serve: Blue aims inside the posts. The serve clears diagonally into the box',
      'return: Rival has to play this one. The return bounces on blue''s side'
    ]),
  ('reach-over-fault',
    'Reaching over the net to hit a ball before it crosses to your side.',
    'Let the ball fully cross the net before you hit it. Your follow-through may cross after contact.',
    'Hitting the ball before it entirely crosses the plane of the net is a fault. Crossing the plane after contact is allowed.',
    array[
      'reach: Blue swats a floater before it crosses the net. Point to the rival',
      'ready: A high floater hangs at the net and blue leans in',
      'smug: Blue celebrates the swat',
      'protest: Rival points: the ball hadn''t crossed, so the hit doesn''t count',
      'volley: Let it cross, then volley. The follow-through may pass the net after contact',
      'winner: The legal volley lands for a clean winner'
    ]),
  ('return-must-bounce',
    'Rushing the net after serving and volleying the return.',
    'Let the return bounce once on your side, then play. After that, volleys are fair game.',
    'The serve and the return must each bounce before being hit. If the serving team volleys the return, it loses the rally.',
    array[
      'rush: Blue volleys the return out of the air after serving. Fault',
      'serve: Blue serves diagonally and starts charging forward',
      'protest: Rival points: the return never bounced',
      'return: The return has to bounce on blue''s side first, like this',
      'ready: Blue waits at the baseline, paddle ready, for that bounce',
      'volley: From the next shot onward, blue''s volley from behind the line is legal'
    ]),
  ('serve-baseline-foot',
    'Stepping on the baseline as you serve.',
    'Keep both feet behind the baseline, with at least one on the ground, until you hit the ball.',
    'The baseline is part of the court. A server touching it when the serve is hit commits a fault, and opponents may call it.',
    array[
      'foot: Blue''s ace lands, but blue''s toe is on the baseline at contact. Fault',
      'serve: The serve itself flies diagonally into the correct box',
      'protest: Rival calls the foot fault',
      'long: The baseline is court. That''s why a ball landing on it is in',
      'ready: Blue sets both feet an inch behind the baseline before serving',
      'return: Legal serve. Rival''s return bounces on blue''s side and the rally is on'
    ]),
  ('serve-kitchen-line',
    'Thinking a serve that lands on the kitchen line is in.',
    'Aim deep. The serve must clear the kitchen line completely.',
    'The kitchen line belongs to the kitchen, so a serve on it is a fault. A serve on the sideline, centerline or baseline is in.',
    array[
      'short: Blue''s serve kisses the kitchen line. Fault',
      'serve: Blue serves diagonally, aiming short',
      'protest: Rival points at the kitchen line',
      'line: Other lines are in. A ball on the sideline counts',
      'long: Aim deep. Baseline paint is in, even on a serve',
      'smug: Blue''s deep serve earns the point'
    ]),
  ('sideline-paint',
    'Calling a ball out because it touched the sideline.',
    'Call it in. Any part of the ball touching the line is good.',
    'A returned ball that lands on any boundary line is in. It is only out if it lands completely outside the line.',
    array[
      'line: Rival''s drive lands on blue''s sideline as blue lets it go. In, point to the rival',
      'smug: Blue celebrates what he thinks is an out ball',
      'protest: Rival points at the paint',
      'out: Out means landing fully outside the line, like this',
      'ready: Blue plays anything near the paint instead of watching it',
      'winner: Blue plays the line ball and wins the rally'
    ]),
  ('whiff-stays-live',
    'Thinking you lose the point because you swung and missed.',
    'Keep watching. A whiffed ball is still live, and if it lands out, you win the rally.',
    'A complete miss is not a fault. The ball stays in play, and a ball that lands out is a fault against whoever hit it.',
    array[
      'miss: Blue swings and completely misses a hard drive, and still wins the rally',
      'out: The missed ball lands just outside the sideline. Rival''s fault',
      'protest: Rival argues blue''s swing made it blue''s ball',
      'body: The only touch that costs blue: the ball hitting his body, like this',
      'ready: A whiff isn''t a hit. Recover and stay ready because the ball is still live',
      'smug: Blue celebrates the point he never touched'
    ])
) as t(slug, mistake, fix, why, visuals)
where n.slug = 'pickleball'
on conflict (niche_id, slug) do nothing;
