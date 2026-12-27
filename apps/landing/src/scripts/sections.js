// The planner below the desk. It's already complete in the page. With motion allowed, it's put back to its
// starting point here (.waiting) and plays once when you reach it (.playing). home.css has the moves.
const moving = matchMedia('(prefers-reduced-motion: no-preference)').matches;
const $ = (selector, from = document) => from.querySelector(selector);
const all = (selector, from = document) => [...from.querySelectorAll(selector)];
const number = elements => elements.forEach((e, i) => e.style.setProperty('--i', i));

// --- Plan out the week: drag the loose video to any box or click one. It stacks on a video that's already there. Left alone, it goes to Wednesday by itself.
const week = $('.week'), yours = $('.yours'), hint = $('.hint');
number(all('.day', week));
const ready = () => { for (const i of all('img', week)) i.loading = 'eager'; };
document.readyState === 'complete' ? ready() : addEventListener('load', ready); // so they're loaded before they drop in
let touched = false;

// Moves the video into a spot from wherever it is on screen
const settle = spot => {
  const from = yours.getBoundingClientRect();
  for (const a of yours.getAnimations()) a.cancel();
  spot.append(yours);
  yours.style.translate = '';
  if (!moving) return;
  const to = yours.getBoundingClientRect();
  const x = from.left + from.width / 2 - to.left - to.width / 2, y = from.top + from.height / 2 - to.top - to.height / 2;
  yours.animate({ translate: [`${x}px ${y}px`, '0 0'], scale: [from.width / to.width, 1] }, { duration: 550, easing: 'cubic-bezier(.3,.9,.25,1)' });
};
const schedule = (day, spot = all('.spot', day).findLast(s => !$('.post:not(.yours)', s))) => {
  const time = spot === $('.spot', day) ? '9:00 AM' : '7:00 PM';
  $('.time', yours).textContent = time;
  hint.textContent = `Set for ${day.dataset.day}, ${time.replace(' ', '\u00a0')}. Try another day?`;
  // The first comment in the pile is about this video. Gone once that comment is answered.
  const when = $('.when');
  if (when) when.textContent = ` · ${day.dataset.day}, ${time}`;
  settle(spot);
  if (moving) all('.icon', yours).forEach((icon, i) => icon.animate({ scale: [0, 1.4, 1] }, { duration: 400, delay: 450 + i * 130, fill: 'backwards' }));
};
// The box nearest the pointer, on the day it's over
const under = e => {
  const day = document.elementsFromPoint(e.clientX, e.clientY).find(el => el.matches('.pick'))?.parentElement;
  if (!day) return null;
  const distance = spot => {
    const box = spot.getBoundingClientRect();
    return Math.hypot(e.clientX - box.left - box.width / 2, e.clientY - box.top - box.height / 2);
  };
  return all('.spot', day).reduce((a, b) => distance(b) < distance(a) ? b : a);
};
let start = null, over = null;
const aim = spot => {
  over?.classList.remove('over');
  over = spot;
  over?.classList.add('over');
};
for (const pick of all('.pick', week)) {
  pick.addEventListener('click', e => {
    touched = true;
    schedule(pick.parentElement, e.detail ? under(e) : undefined); // a key press has no position
  });
  pick.addEventListener('pointermove', e => aim(under(e)));
  pick.addEventListener('pointerleave', () => aim(null));
}

yours.addEventListener('pointerenter', () => { touched = true; });
yours.addEventListener('pointerdown', e => {
  if (e.button || start) return;
  touched = true;
  start = { id: e.pointerId, x: e.pageX, y: e.pageY };
  yours.setPointerCapture(e.pointerId);
  yours.classList.add('held');
});
yours.addEventListener('pointermove', e => {
  if (e.pointerId !== start?.id) return;
  yours.style.translate = `${e.pageX - start.x}px ${e.pageY - start.y}px`;
  aim(under(e));
});
const drop = e => {
  if (e.pointerId !== start?.id) return;
  const spot = e.type === 'pointerup' && over;
  start = null;
  yours.classList.remove('held');
  aim(null);
  spot ? schedule(spot.parentElement, spot) : settle(yours.parentElement);
};
yours.addEventListener('pointerup', drop);
yours.addEventListener('pointercancel', drop);

// --- Start when it's in view, unless you're already past it
if (moving && week.getBoundingClientRect().bottom >= 0) {
  const watch = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return;
    watch.disconnect();
    week.classList.replace('waiting', 'playing');
    setTimeout(() => { if (!touched) schedule($('[data-day=Wednesday]')); }, 2600);
  }, { rootMargin: '0px 0px -25%' });
  week.classList.add('waiting');
  watch.observe(week);
}
