// The heap of comments: it's already there, with the penguin poking out, and every reply you send lands on top.
// This one moves even for people who ask for less motion, on purpose.
import { WAITING } from './comments.js';

const $ = selector => document.querySelector(`.pile ${selector}`);
const section = document.querySelector('.pile'), canvas = $('canvas');
const seconds = () => performance.now() / 1000;
const APPS = { youtube: 'YouTube', instagram: 'Instagram', facebook: 'Facebook' }, FACES = ['coral', 'green', 'violet', 'pink'];

let pile = null, at = 0, sending = false, wake = () => {};

// --- Answering
const bring = () => $('.next').animate(
  [{ opacity: 0, translate: '45% 30%', rotate: '9deg', scale: 0.55 }, { opacity: 1, offset: 0.3 }, { opacity: 1, translate: '0 0', rotate: '0deg', scale: 1 }],
  { duration: 650, easing: 'cubic-bezier(.2,1.15,.35,1)', fill: 'backwards' },
);
const fill = ([name, app, colour, words, answer, [image, title, channel]]) => {
  $('.about img').src = `/home/${image}.avif`;
  $('.about b').textContent = title;
  $('.channel').textContent = channel;
  $('.when')?.remove(); // only the video from the planner has a time
  $('.face').textContent = name[0];
  $('.face').className = `face ${FACES[colour]}`;
  $('.who').textContent = name;
  $('.comment .icon').setAttribute('aria-label', `on ${APPS[app]}`);
  $('.comment use').setAttribute('href', `#${app}`);
  $('.words').textContent = words;
  $('.reply small').textContent = 'Suggested reply';
  $('.suggestion').textContent = answer;
};
const send = async () => {
  const next = $('.next'), reply = $('.reply'), suggestion = $('.suggestion'), words = suggestion.textContent.trim();
  if (sending) return;
  if (!words) return suggestion.focus();
  sending = true;
  suggestion.removeAttribute('contenteditable');
  const inside = section.contains(document.activeElement) || document.activeElement === document.body;

  // The reply shrinks into a card above the heap, where the 3D one takes over and drops.
  const outer = section.getBoundingClientRect(), box = reply.getBoundingClientRect();
  const card = document.createElement('div'), to = pile?.from(at) ?? { x: outer.width * 0.7, y: outer.height * 0.35, width: 230, height: 110 };
  card.className = 'flying';
  card.append(document.createElement('small'), document.createElement('p'));
  card.firstChild.textContent = 'Crux Lab';
  card.lastChild.textContent = words;
  section.append(card);
  const size = (left, top, width, height, radius) => ({ left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`, borderRadius: `${radius}px` });
  const x = box.left - outer.left, y = box.top - outer.top, left = to.x - to.width / 2, top = to.y - to.height / 2;
  const flight = card.animate([
    { ...size(x, y, box.width, box.height, 20), rotate: '0deg' },
    { ...size((x + left) / 2, Math.min(y, top) - 40, (box.width + to.width) / 2, (box.height + to.height) / 2, 24), rotate: '-7deg' },
    { ...size(left, top, to.width, to.height, to.width * 0.084), rotate: '0deg' },
  ], { duration: 520, easing: 'cubic-bezier(.45,.05,.4,1)', fill: 'forwards' });
  reply.style.visibility = 'hidden';
  next.animate({ opacity: [1, 0], scale: [1, 0.94] }, { duration: 260, fill: 'forwards' });
  await flight.finished;
  if (pile) {
    pile.send(at, words, seconds());
    wake();
    requestAnimationFrame(() => requestAnimationFrame(() => card.remove()));
  } else card.animate({ opacity: 0 }, { duration: 200 }).finished.then(() => card.remove());

  // A fresh card for the next comment
  at++;
  const over = at === WAITING.length;
  next.replaceWith(next.cloneNode(true));
  $('.reply').style.visibility = '';
  $('.about').hidden = $('.comment').hidden = $('.reply').hidden = over;
  $('.done').hidden = !over;
  if (!over) fill(WAITING[at]);
  bring();
  if (inside) $(over ? '.done .button' : '.approve').focus({ preventScroll: true });
  sending = false;
};

const LONGEST = 120;
const edit = () => {
  const suggestion = $('.suggestion');
  suggestion.contentEditable = 'true';
  suggestion.role = 'textbox';
  suggestion.ariaLabel = 'Your reply';
  suggestion.focus();
  getSelection().selectAllChildren(suggestion);
  getSelection().collapseToEnd();
};
section.addEventListener('click', e => {
  if (e.target.closest('.approve')) send();
  else if (e.target.closest('.edit')) edit();
});
section.addEventListener('beforeinput', e => {
  // Plain text only, and no longer than a card can hold
  const added = e.data ?? e.dataTransfer?.getData('text/plain') ?? '';
  if (e.inputType.startsWith('format') || e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') return e.preventDefault();
  if (added && e.target.textContent.length - getSelection().toString().length + added.length > LONGEST) return e.preventDefault();
  if (!e.dataTransfer || !added) return;
  e.preventDefault();
  document.execCommand('insertText', false, added.replace(/\s+/g, ' '));
});
section.addEventListener('input', () => { $('.reply small').textContent = 'Your reply'; });
section.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !e.target.matches('.suggestion')) return;
  e.preventDefault();
  send();
});

// --- The heap
const load = async () => {
  const { createPile } = await import('./scene.js');
  const small = Math.min(innerWidth, innerHeight) < 700, heap = await createPile(canvas, small ? 0.5 : 1);
  const fit = () => {
    const outer = canvas.getBoundingClientRect(), { left, top, width } = $('picture').getBoundingClientRect();
    heap.resize(canvas.clientWidth, canvas.clientHeight, Math.min(devicePixelRatio, 2), { x: left - outer.left, y: top - outer.top, width });
  };
  fit();
  await heap.compile();

  let running = 0, last = 0, moving = 0;
  const frame = now => {
    running = requestAnimationFrame(frame);
    if (now > moving && now - last < 30) return; // 30 frames a second is enough for an idle penguin
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const { busy, over } = heap.draw(now / 1000, dt);
    if (busy) moving = now + 300;
    canvas.style.cursor = over ? 'pointer' : '';
  };
  wake = () => { moving = performance.now() + 300; };
  heap.draw(seconds(), 0.001);
  canvas.classList.add('live');
  pile = heap;

  new ResizeObserver(() => { fit(); wake(); }).observe(canvas);
  new IntersectionObserver(([e]) => {
    cancelAnimationFrame(running);
    if (!e.isIntersecting) return;
    last = performance.now();
    running = requestAnimationFrame(frame);
  }).observe(canvas);
  const point = e => {
    const b = canvas.getBoundingClientRect();
    heap.point((e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height);
    wake();
  };
  section.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') point(e); }, { passive: true });
  section.addEventListener('pointerleave', heap.leave);
  canvas.addEventListener('click', e => { point(e); heap.draw(seconds(), 0.001); heap.poke(); wake(); });
};
// Fetched shortly before it's needed. No 3D available: the picture stays, and replying still works.
const near = new IntersectionObserver(([e]) => {
  if (!e.isIntersecting) return;
  near.disconnect();
  load().catch(console.error);
}, { rootMargin: '1500px 0px' });
near.observe(section);
