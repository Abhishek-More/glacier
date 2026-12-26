// Swaps the still picture of the desk for the live 3D one, once the page itself has loaded.
import { createDesk } from './scene.js';

const canvas = document.querySelector('.view canvas');
const tall = matchMedia('(max-aspect-ratio: 9/10)');

async function start() {
  if (document.readyState !== 'complete') await new Promise(r => addEventListener('load', r, { once: true }));
  const desk = await createDesk(canvas, { detail: Math.min(innerWidth, innerHeight) < 700 ? 0.6 : 1 });

  // Drawn at twice the size even on ordinary screens, or the small print on the cards can't be read. Slow devices drop
  // to softest, which is still sharp enough for that on a high-density screen.
  const softest = Math.min(devicePixelRatio, 1.5);
  let sharpness = 2, touched = 0, poked = false;
  const fit = () => desk.resize(Math.round(canvas.clientWidth * sharpness), Math.round(canvas.clientHeight * sharpness), tall.matches);
  fit();
  await desk.compile();

  const clips = Object.entries({ youtube: 'dyno', instagram: 'rally', facebook: 'bathang' }).map(([app, name]) => {
    const video = Object.assign(document.createElement('video'), { muted: true, loop: true, playsInline: true, src: `/home/clip-${name}.mp4` });
    video.addEventListener('playing', () => desk.play(app, video), { once: true });
    return { app, video, held: false };
  });
  // held: paused by a visitor, or by a browser that won't autoplay, rather than by scrolling away
  const hold = (clip, held) => {
    clip.held = held;
    desk.pause(clip.app, held);
    if (held) return clip.video.pause();
    clip.video.play().catch(e => { if (e.name === 'NotAllowedError') hold(clip, true); });
  };

  const at = e => {
    const box = canvas.getBoundingClientRect();
    touched = performance.now();
    desk.point((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height);
  };
  canvas.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') at(e); }, { passive: true });
  canvas.addEventListener('pointerleave', desk.leave);
  canvas.addEventListener('click', e => { at(e); poked = true; });

  // Scrolling down to the paper sends a penguin onto it, once the spot where it lands is in view.
  const arrive = () => {
    const box = canvas.getBoundingClientRect();
    if (box.top + box.height * 0.9 > innerHeight) return;
    removeEventListener('scroll', arrive);
    touched = performance.now() + 1000; // full rate until it has landed
    desk.hop();
  };
  addEventListener('scroll', arrive, { passive: true });

  let running = 0, last = 0, slow = 0, frames = 0;
  const frame = now => {
    running = requestAnimationFrame(frame);
    // 30 frames a second is enough for idle penguins. Pointing at things gets the full rate.
    const resting = now - touched > 1500;
    if (resting && now - last < 30) return;
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    canvas.style.cursor = desk.draw(now / 1000, dt) ? 'pointer' : '';
    canvas.classList.add('live');
    if (poked) {
      poked = false;
      const app = desk.poke(), clip = clips.find(c => c.app === app);
      if (clip) hold(clip, !clip.held);
    }
    if (resting) return;
    // Trade sharpness for smoothness on slower devices.
    slow += dt > 0.024;
    if (++frames < 60) return;
    if (slow > 30 && sharpness > softest) {
      sharpness = Math.max(softest, sharpness * 0.75);
      fit();
    }
    slow = frames = 0;
  };
  new ResizeObserver(fit).observe(canvas);
  new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(running);
    if (!entry.isIntersecting) return clips.forEach(c => c.video.pause());
    last = performance.now();
    running = requestAnimationFrame(frame);
    for (const c of clips) if (!c.held && c.video.paused) hold(c, false);
  }).observe(canvas);
}

// No 3D available: the picture stays.
start().catch(console.error);
