// Swaps the picture of the line for the live one, shortly before you scroll to it.
import { createLine } from './scene.js';

const section = document.querySelector('footer'), canvas = section.querySelector('canvas');
const seconds = () => performance.now() / 1000;

async function load() {
  const line = await createLine(canvas);
  const fit = () => line.resize(canvas.clientWidth, canvas.clientHeight, Math.min(devicePixelRatio, 2));
  fit();
  await line.compile();

  const video = Object.assign(document.createElement('video'), { muted: true, loop: true, playsInline: true, src: '/home/clip-bathang.mp4' });
  video.addEventListener('playing', () => line.play(video), { once: true });

  // Already on screen? Then nobody slides in, they're just there.
  const box = section.getBoundingClientRect();
  if (box.top < innerHeight && box.bottom > 0) line.arrive(-Infinity);
  else {
    const start = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      start.disconnect();
      line.arrive(seconds() + 0.3);
    }, { threshold: 0.4 });
    start.observe(section.querySelector('header'));
  }

  let running = 0, last = 0;
  const frame = now => {
    running = requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    section.style.cursor = line.draw(now / 1000, dt) ? 'pointer' : '';
    canvas.classList.add('live');
  };
  new ResizeObserver(fit).observe(canvas);
  new IntersectionObserver(([e]) => {
    cancelAnimationFrame(running);
    if (!e.isIntersecting) return video.pause();
    last = performance.now();
    running = requestAnimationFrame(frame);
    video.play().catch(() => {}); // not allowed to autoplay: the phone stays dark
  }).observe(canvas);

  const point = e => {
    const b = canvas.getBoundingClientRect();
    line.point((e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height);
  };
  const invite = document.querySelector('#invite');
  section.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') point(e); }, { passive: true });
  section.addEventListener('pointerleave', line.leave);
  section.addEventListener('click', e => {
    if (e.target.closest('a, button, dialog')) return;
    point(e);
    line.draw(seconds(), 0.001);
    if (line.poke()) document.querySelector('#ask').click();
    if (e.pointerType !== 'mouse') line.leave();
  });
  // Once you've asked, the drawing of you becomes real.
  invite.addEventListener('close', () => { if (invite.dataset.sent) line.join(seconds() + 0.3); });
}

// Phones and anyone who asks for less motion keep the picture, and so does a browser without 3D.
if (matchMedia('(min-width: 1001px) and (prefers-reduced-motion: no-preference)').matches) {
  const near = new IntersectionObserver(([e]) => {
    if (!e.isIntersecting) return;
    near.disconnect();
    load().catch(console.error);
  }, { rootMargin: '1200px 0px' });
  near.observe(section);
}
