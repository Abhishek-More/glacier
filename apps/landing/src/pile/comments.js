// Everything written on the cards. Line breaks are set by hand, because bake.js needs to know how tall each card is.
// name, where they wrote it, colour, words
export const COMMENTS = [
  ['Priya', 'youtube', 3, 'my forearms felt this'],
  ['Leo', 'instagram', 0, 'wait, do it again\nbut slower'],
  ['Dana', 'facebook', 1, 'Sending this to my\ndoubles partner'],
  ['Theo', 'youtube', 2, 'ok but what shoes\nare those'],
  ['Nina', 'instagram', 3, 'I have been doing\nthis wrong for\n3 years'],
  ['Ivy', 'facebook', 0, 'The bat hang got me'],
  ['Omar', 'instagram', 2, 'Part 2 please'],
  ['Kate', 'youtube', 0, 'Fell off. Trying\nagain tomorrow.'],
  ['Ben', 'facebook', 3, 'My coach says\nthe same thing'],
  ['Eli', 'youtube', 2, 'He just LEFT\nthe wall'],
  ['Jun', 'instagram', 0, 'this fixed my serve'],
  ['Amir', 'facebook', 2, 'Who is winning\nthis rally?'],
  ['Zoe', 'youtube', 3, 'New here, what\nis a dyno?'],
  ['Tess', 'youtube', 0, 'the slow motion\nat the end, wow'],
  ['Gus', 'facebook', 1, 'Showed this to my\ndad. He is hooked.'],
  ['Lina', 'instagram', 2, 'Saving this\nfor Saturday'],
  ['Hugo', 'youtube', 3, 'Do one on heel\nhooks next'],
  ['Mia', 'facebook', 0, 'That rally had me\nholding my breath'],
  ['Andre', 'instagram', 1, 'nobody told me\nthis in 2 years'],
  ['Fern', 'youtube', 2, 'Which gym is this?'],
  ['Paul', 'facebook', 3, 'I felt that fall\nfrom here'],
  ['Suki', 'instagram', 0, 'my partner needs\nto see this'],
  ['Cole', 'youtube', 1, 'Tried it. It works!'],
  ['Bea', 'facebook', 2, 'Best explanation\nso far'],
  ['Yusuf', 'instagram', 3, 'ok I get it now'],
  ['Greta', 'youtube', 0, 'Can you do this\nwith small hands?'],
  ['Finn', 'facebook', 1, 'Lost every point.\nStill fun.'],
  ['Noor', 'instagram', 2, 'the little chalk puff'],
  ['Will', 'youtube', 3, 'Is that a legal\nserve though?'],
  ['Ana', 'facebook', 0, 'More of these\nplease!'],
  ['Dev', 'instagram', 1, 'I need new shoes\nafter this'],
  ['Lou', 'youtube', 2, 'Watched it\nfour times'],
  ['Pia', 'facebook', 3, 'We play like this\nevery Sunday'],
  ['Rae', 'instagram', 0, 'the shoe squeak!!'],
  ['Kofi', 'facebook', 1, 'My kids want to\ntry climbing now'],
  ['Elsa', 'youtube', 2, 'Why does he\njump so early?'],
  ['Milo', 'instagram', 3, 'legal. final answer.'],
  ['Vera', 'facebook', 0, 'I would have\ndropped that'],
  ['Otto', 'youtube', 1, 'What grade is\nthis one?'],
  ['Iris', 'instagram', 2, 'this but on\na slab please'],
  ['Hank', 'facebook', 3, 'Good tip, thanks'],
  ['Joy', 'youtube', 0, 'Can beginners\ntry this?'],
  ['Max', 'instagram', 1, 'the paddle spin!!'],
  ['Lena', 'facebook', 2, 'Sent this to my\nwhole league'],
  ['Arlo', 'youtube', 3, 'So close on that\nlast hold'],
  ['Wren', 'instagram', 0, 'never skipping\nwarm up again'],
  ['Tariq', 'facebook', 1, 'Which paddle\nis that?'],
  ['Faye', 'youtube', 2, 'I paused it to\ncheck. Fault.'],
  ['Nico', 'instagram', 3, 'ok this one\nis for me'],
];

// Replies already on the pile. They're from the channel, so they have no name on them.
export const REPLIES = ['Part 2 is on Friday.', 'Slow version is up\nnow.', 'Small hands work\nfine.', 'You will get there!', 'It’s legal, promise.', 'A jump where you\nlet go.'];

// The videos they're about: picture, title, channel
const DEADPOINT = ['day-6', 'How to time a deadpoint', 'Crux Lab'], JUMP = ['day-3', 'How to jump for a hold', 'Crux Lab'];
const SWING = ['day-10', 'How to stop swinging off the wall', 'Crux Lab'], KITCHEN = ['day-2', 'Both feet out. Still a kitchen fault?', 'Paddle IQ'];

// The ones to answer, in order. The first is also written in Comments.astro.
export const WAITING = [
  ['Maya', 'youtube', 0, 'Does this work the same on an overhang, or only on vertical?', 'Works on both. On an overhang, keep your hips closer to the wall.', DEADPOINT],
  ['Jordan', 'instagram', 1, 'So the kitchen line counts too??', 'Yep, the line is part of the kitchen.', KITCHEN],
  ['Rosa', 'instagram', 3, 'How long until it stops being scary?', 'A few sessions. Start low and practice letting go.', JUMP],
  ['Marcus', 'youtube', 1, 'Is it still a fault if my hat falls in the kitchen?', 'If you were volleying, yes. Hats count. Sorry.', KITCHEN],
  ['Sam', 'facebook', 2, 'Tried this at the gym tonight. Finally stopped barn dooring!', 'Love it! Try it on a smaller hold next.', SWING],
];

// Card sizes in the 3D scene, where 200 pixels of artwork make one unit
export const WIDTH = 310, THICK = 0.07;
export const tall = lines => 60 + lines * 29;
export const lines = words => words.split('\n').length;
// A reply you send always gets a card with room for three lines.
export const SENT = 3;

// Where the penguin stands, and the camera both the bake and the page use
export const SPOT = [1.5, 1.9], SIZE = 0.078;
export const CAMERA = { size: [1400, 960], eye: [0, 8, 8.8], target: [0, 0.5, -0.6], fov: 30 };
