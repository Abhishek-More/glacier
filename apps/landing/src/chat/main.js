// The chat window. The first conversation is already in the page, finished. With motion allowed, it's cleared here and plays
// once you reach it. The buttons beside it play the others.
import { asked, checked, CONVERSATIONS, finished, receipt } from './conversations.js';

const section = document.querySelector('.talk'), $ = selector => section.querySelector(selector);
const thread = $('.thread'), messages = $('.messages'), box = $('.box'), line = $('.box p'), penguin = $('.penguin'), pills = [...section.querySelectorAll('.pills button')];
const moving = matchMedia('(prefers-reduced-motion: no-preference)').matches;

let current = 0, playing = 0;
// Keeps the newest line in view, like the real chat
const follow = () => {
  const { paddingTop, paddingBottom } = getComputedStyle(thread), room = thread.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom);
  messages.style.translate = `0 ${Math.min(0, room - messages.offsetHeight)}px`;
};
const add = (to, html) => {
  to.insertAdjacentHTML('beforeend', html);
  follow();
  return to.lastElementChild;
};
const type = (words = '', video = null) => {
  line.textContent = words;
  box.querySelector('img')?.remove();
  if (video) box.insertAdjacentHTML('afterbegin', `<img src="${video}" alt="">`);
};
const clear = () => {
  messages.replaceChildren();
  messages.style.translate = '';
  type();
  box.classList.remove('typing');
};

async function play(n) {
  const mine = ++playing, { ask, video, steps, words, offer } = CONVERSATIONS[n];
  // False once another conversation has taken over
  const wait = async ms => {
    await new Promise(done => { setTimeout(done, ms); });
    return mine === playing;
  };
  current = n;
  pills.forEach((pill, i) => { pill.ariaPressed = String(i === n); });
  clear();
  if (!moving) {
    messages.innerHTML = finished(CONVERSATIONS[n]);
    return follow();
  }

  messages.ariaBusy = 'true'; // so it's read out once, when it's complete
  if (!await wait(350)) return;
  type('', video);
  box.classList.add('typing');
  if (video && !await wait(500)) return;
  for (const letter of ask) {
    line.textContent += letter;
    if (!await wait(letter === '.' ? 160 : 24)) return;
  }
  if (!await wait(450)) return;
  clear();
  add(messages, asked(CONVERSATIONS[n]));
  if (!await wait(400)) return;

  const answer = add(messages, '<div class="answered"></div>');
  const working = add(answer, '<p class="step working"><span>Thinking</span></p>');
  if (!await wait(800)) return;
  for (const [doing, did] of steps) {
    working.firstElementChild.textContent = doing;
    if (!await wait(1200)) return;
    answer.querySelector('.step:not(.working)')?.remove();
    working.insertAdjacentHTML('beforebegin', checked(did));
  }
  working.remove();

  const text = add(answer, '<p></p>');
  for (const [piece, bold] of words) for (const word of piece.split(' ')) {
    add(text, bold ? `<b class="word">${word}</b>` : `<span class="word">${word}</span>`).after(' ');
    if (!await wait(55)) return;
  }
  if (!await wait(300)) return;
  add(answer, offer);
  messages.ariaBusy = 'false';
}

pills.forEach((pill, i) => pill.addEventListener('click', () => {
  messages.ariaLive = 'polite'; // not for the one that plays by itself
  void play(i);
}));
messages.addEventListener('click', e => {
  const button = e.target.closest('.buttons button');
  if (!button) return;
  const yes = button.matches('.yes'), card = button.closest('.card');
  card.insertAdjacentHTML('afterend', yes ? receipt(CONVERSATIONS[current].done) : '<p class="step" tabindex="-1">Left as is</p>');
  card.nextElementSibling.focus({ preventScroll: true });
  card.remove();
  follow();
  if (yes && moving) penguin.classList.add('cheering');
});
penguin.addEventListener('animationend', () => penguin.classList.remove('cheering'));
new ResizeObserver(follow).observe(thread);

// Start when it's in view, unless you're already past it
if (moving && thread.getBoundingClientRect().bottom >= 0) {
  clear();
  const watch = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return;
    watch.disconnect();
    if (!playing) void play(0);
  }, { threshold: 0.4 });
  watch.observe(thread);
}
