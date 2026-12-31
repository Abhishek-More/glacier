// The conversations in the chat window, all made up. Ask.astro shows the first one finished, and main.js plays them.
const check = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
const item = (image, title) => `<div class="item"><img src="/home/${image}" alt=""><p><b>${title}</b>Crux Lab</p></div>`;
const buttons = (yes, no) => `<div class="buttons"><button class="yes" type="button">${yes}</button><button class="no" type="button">${no}</button></div>`;

// pill: what you press. steps: what Glacier is doing, and what it says once that's done. words: the answer in pieces, bold
// or not. offer: the card below it. done: what replaces the card after a yes
export const CONVERSATIONS = [
  {
    pill: 'Post this when we get the most views',
    ask: 'Bat hang tip for Crux Lab. Post it when we get the most views.',
    video: '/home/clip-bathang.webp',
    steps: [['Checking the numbers', 'Checked the numbers'], ['Preparing the post', 'Checked 2 things']],
    words: [['Your videos get'], ['38% more views at 6 PM.', true], ['The next free one is Friday, so here’s the post.']],
    offer: `<div class="card"><div>${item('clip-bathang.webp', 'How to bat hang')}<p class="when"><b>6:00 PM</b>Friday, December 25</p>
      <p class="caption">Hook your toes, let go and hang. Save this one for your next gym day.<br>#bouldering #climbing #bathang</p></div>${buttons('Schedule', 'Not now')}</div>`,
    done: ['Scheduled for Friday, 6:00 PM', 'How to bat hang'],
  },
  {
    pill: 'What’s going out tomorrow?',
    ask: 'What’s going out tomorrow?',
    steps: [['Reading the schedule', 'Read the schedule']],
    words: [['One video goes out tomorrow.']],
    offer: `<div class="post-row">6:00 PM${item('day-3.avif', 'Six feet up a wall')}</div>`,
  },
  {
    pill: 'Which comments need a reply?',
    ask: 'Which comments need a reply?',
    steps: [['Reading comments', 'Read comments'], ['Preparing a reply', 'Checked 2 things']],
    words: [['Just this one, from Maya. Here’s a reply you could send.']],
    offer: `<div class="card"><div><p class="caption">Why you keep falling off</p><p class="wrote">Does this work the same on an overhang, or only on vertical?</p>
      <p class="caption">Your reply</p><p>Works on both. On an overhang, keep your hips closer to the wall.</p></div>${buttons('Send reply', 'Skip')}</div>`,
    done: ['Reply sent', 'to Maya'],
  },
];

export const asked = ({ ask, video }) => `<div class="asked">${video ? `<img src="${video}" width="400" height="712" alt="The attached video">` : ''}<p>${ask}</p></div>`;
export const checked = words => `<p class="step">${check}${words}</p>`;
export const receipt = ([what, which]) => `<p class="receipt" tabindex="-1">${check}<b>${what}</b>${which}</p>`;
export const finished = c => `${asked(c)}<div class="answered">${checked(c.steps.at(-1)[1])}<p>${c.words.map(([words, bold]) => bold ? `<b>${words}</b>` : words).join(' ')}</p>${c.offer}</div>`;
