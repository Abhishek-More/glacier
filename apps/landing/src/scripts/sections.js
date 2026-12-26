// Movement for the sections below the desk. Each one is already complete in the page. With motion allowed, it's
// put back to its starting point here (.waiting) and plays once when you reach it (.playing). home.css has the moves.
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

// --- Send it everywhere: click a video to pause it
for (const button of all('.clip')) {
  const video = $('video', button);
  let held = !moving;
  const show = () => {
    button.classList.toggle('paused', held);
    button.setAttribute('aria-label', held ? 'Play video' : 'Pause video');
  };
  const play = () => video.play().catch(e => {
    if (e.name !== 'NotAllowedError') return;
    held = true;
    show();
  });
  show();
  button.addEventListener('click', () => {
    held = !held;
    show();
    held ? video.pause() : play();
  });
  new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return video.pause();
    if (!held) play();
  }, { threshold: 0.25 }).observe(button);
}

// --- See what worked: thousands of views a day for each brand, [Crux Lab, Paddle IQ]
const VIEWS = [
  [9.3, 6.3], [8.6, 6.2], [6.4, 7.3], [8.3, 6], [8.4, 5.7], [7.3, 7.3], [7.8, 7.6], [6.1, 8.4], [6.8, 7.8], [8, 5.8],
  [8.4, 6.7], [7.7, 6.8], [10.3, 5.7], [7.9, 5.8], [6.5, 7.5], [9.2, 6.7], [7.7, 7.4], [6.4, 7.4], [10.1, 6], [8.4, 7.4],
  [8.9, 7.4], [10.3, 8.2], [11.6, 7.5], [8.7, 6.4], [8.2, 5.7], [10.2, 7], [8.3, 9.3], [10.8, 7.6], [8, 9.3], [9.6, 9.1],
];
const chart = $('.bars'), tip = $('.tip'), total = $('.total');
const bars = VIEWS.map(([crux, paddle], i) => {
  const bar = document.createElement('i');
  for (const views of [paddle, crux]) {
    const part = document.createElement('b');
    part.style.height = `${views / 19.4 * 100}%`;
    bar.append(part);
  }
  bar.style.setProperty('--i', i);
  return bar;
});
chart.append(...bars);

let hovered = -1;
const jump = (bar, height) => bar?.animate(
  [{ translate: '0 0', easing: 'cubic-bezier(.2,.7,.4,1)' }, { translate: `0 ${-height}px`, offset: 0.35, easing: 'cubic-bezier(.5,0,.8,.6)' }, { translate: '0 0', offset: 0.75 }, { translate: `0 ${-height * 0.16}px`, offset: 0.87 }, { translate: '0 0' }],
  { duration: 520 },
);
chart.addEventListener('pointermove', e => {
  const box = chart.getBoundingClientRect(), shown = bars.filter(b => b.offsetWidth);
  const at = Math.min(shown.length - 1, Math.max(0, Math.floor((e.clientX - box.left) / box.width * shown.length)));
  const i = bars.indexOf(shown[at]);
  if (i === hovered) return;
  hovered = i;
  if (moving) for (const [offset, height] of [[0, 34], [-1, 16], [1, 16], [-2, 6], [2, 6]]) jump(bars[i + offset], height);
  const day = new Date(2026, 10, 26 + i).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  tip.textContent = `${day}  ·  ${(VIEWS[i][0] + VIEWS[i][1]).toFixed(1)}K views`;
  tip.style.left = `${bars[i].offsetLeft + bars[i].offsetWidth / 2}px`;
  tip.classList.add('on');
}, { passive: true });
chart.addEventListener('pointerleave', () => {
  hovered = -1;
  tip.classList.remove('on');
});
const count = () => {
  const goal = parseFloat(total.textContent), start = performance.now();
  const tick = now => {
    const t = Math.min(1, (now - start) / 1400);
    total.textContent = `${(goal * (1 - (1 - t) ** 4)).toFixed(2)}K`;
    if (t < 1) requestAnimationFrame(tick);
  };
  tick(start);
};

// --- Start each one when it's in view
if (moving) {
  const wednesday = () => setTimeout(() => { if (!touched) schedule($('[data-day=Wednesday]')); }, 2600);
  const extra = { week: wednesday, figures: count };
  const watch = new IntersectionObserver(entries => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      watch.unobserve(target);
      target.classList.replace('waiting', 'playing');
      extra[target.dataset.scene]?.();
    }
  }, { rootMargin: '0px 0px -25%' });
  for (const scene of all('[data-scene]')) {
    if (scene.getBoundingClientRect().bottom < 0) continue; // already scrolled past
    scene.classList.add('waiting');
    watch.observe(scene);
  }
}
