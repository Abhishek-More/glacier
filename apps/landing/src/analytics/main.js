// The Analytics window. It's already complete in the page. With motion allowed, the chart is hidden here and draws itself
// once you reach it. Everyone can switch it and read a day from it.
import { chart, DAYS, METRICS, total } from './chart.js';

const app = document.querySelector('.stats .window'), plot = app.querySelector('.plot'), compare = app.querySelector('.compare');
const $ = selector => app.querySelector(selector);
const moving = matchMedia('(prefers-reduced-motion: no-preference)').matches;

let metric = 'views', drawn = null, read = null, count = 0;
const draw = play => {
  drawn = chart(metric, plot.clientWidth, plot.clientWidth < 600 ? 190 : 300, metric === 'views' && compare.querySelector('input').checked);
  read = null;
  $('.tip').hidden = true;
  $('.lines').innerHTML = drawn.svg;
  if (!play || !moving) return;
  $('.lines').classList.remove('drawing');
  void plot.offsetWidth; // starts the animation over
  $('.lines').classList.add('drawing');
  for (const brand of plot.querySelectorAll('g')) [...brand.querySelectorAll('rect')].forEach((bar, i) => { bar.style.animationDelay = `${i * 25}ms`; });
};
const label = () => {
  const { title, total: end, change, note, brands } = METRICS[metric], mine = ++count, began = performance.now();
  $('.title').textContent = title;
  $('.change').textContent = change;
  $('.note').textContent = note;
  app.querySelectorAll('.brands b').forEach((b, i) => { b.textContent = brands[i]; });
  compare.classList.toggle('away', metric !== 'views');
  const climb = now => {
    if (mine !== count) return;
    const part = moving ? Math.min(1, Math.max(0, (now - began) / 1300)) : 1;
    $('.total').textContent = total(metric, end * (1 - (1 - part) ** 3));
    if (part < 1) requestAnimationFrame(climb);
  };
  climb(began);
};

$('.metrics').addEventListener('change', e => {
  metric = e.target.value;
  label();
  draw(true);
});
compare.addEventListener('change', () => draw(true));

// Reading a day
const point = i => {
  if (i === read) return;
  read = i;
  const tip = $('.tip');
  tip.hidden = i === null;
  $('.here').innerHTML = i === null ? '' : drawn.marker(i);
  if (i === null) return;
  tip.innerHTML = drawn.reading(i);
  const left = drawn.x(i) + 14, fits = left + tip.offsetWidth <= drawn.right;
  tip.style.translate = `${fits ? left : Math.max(0, drawn.x(i) - 14 - tip.offsetWidth)}px 14px`;
};
plot.addEventListener('pointermove', e => {
  const i = Math.round((e.clientX - plot.getBoundingClientRect().left) / drawn.right * (DAYS - 1));
  point(Math.min(DAYS - 1, Math.max(0, i)));
});
plot.addEventListener('pointerleave', () => point(null));

// Videos and Brands
const tabs = [...app.querySelectorAll('[role=tab]')];
const open = tab => tabs.forEach(t => {
  t.ariaSelected = String(t === tab);
  t.tabIndex = t === tab ? 0 : -1;
  document.getElementById(t.getAttribute('aria-controls')).hidden = t !== tab;
});
tabs.forEach((tab, i) => {
  tab.addEventListener('click', () => open(tab));
  tab.addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const other = tabs[1 - i];
    open(other);
    other.focus();
  });
});

draw(false);
let width = plot.clientWidth;
new ResizeObserver(() => {
  if (plot.clientWidth === width) return;
  width = plot.clientWidth;
  draw(false);
}).observe(plot);

// Start when it's in view, unless you're already past it
if (moving && app.getBoundingClientRect().bottom >= 0) {
  app.classList.add('waiting');
  const watch = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return;
    watch.disconnect();
    app.classList.remove('waiting');
    label();
    draw(true);
  }, { rootMargin: '0px 0px -25%' });
  watch.observe(plot);
}
