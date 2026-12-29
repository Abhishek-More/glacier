import { useEffect, useRef, type RefObject } from 'react';

// The landing page's penguin, block for block (apps/landing/src/desk/penguin.js), made of specks of snow.
// One row per layer from the top. k: navy, w: white, x: eye, o: orange
const HEAD = ['kkkkkk', 'kkkkkkkk', 'kkwwkkwwkk', 'kwwwwwwwwk', 'kwxwwwwxwk', 'kwwwwwwwwk', 'kwwwwwwwwk'];
const BODY = ['kwwwwwwwwk', 'kwwwwwwwwk', 'kwwwwwwwwk', 'kwwwwwwwwk', 'kwwwwwwk', 'kkwwwwkk'];
const SIDES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const TALL = 14.4; // blocks, with a little air
/** Pixels: the tallest it gets, the shortest that still looks like one, and how far its feet are from the bottom. */
const MAX = 210, MIN = 120, GROUND = 20;
const CELL = 3.2; // pixels per cell of the depth grid that hides the far side

type Cell = [x: number, y: number, z: number, color: string];
type Speck = { part: number; color: string; x: number; y: number; z: number; nx: number; ny: number; nz: number; shaded: boolean; size: number; chance: number };
enum Part { Body, Head, Left, Right, FootLeft, FootRight }

/** Fills each row as an oval slice. */
function solid(rows: string[], top: number) {
  const cells = new Map<string, Cell>();
  rows.forEach((row, j) => [...row].forEach((c, i) => {
    const half = row.length / 2, x = i + 0.5 - half, y = top - j - 0.5;
    const depth = Math.round(half * 0.86 * Math.sqrt(1 - (x / (half + 0.35)) ** 2));
    for (let z = -depth; z <= depth; z++) cells.set(`${x},${y},${z}`, [x, y, z, z > 0 ? c : 'k']);
  }));
  return [...cells.values()];
}
const box = (xs: number[], ys: number[], zs: number[], c: string) => xs.flatMap(x => ys.flatMap(y => zs.map((z): Cell => [x, y, z, c])));

/** Specks on every side of a block that nothing covers. */
function specks(cells: Cell[], part: Part): Speck[] {
  const taken = new Set(cells.map(([x, y, z]) => `${x},${y},${z}`));
  const loose = () => (Math.random() - 0.5) * 0.13;
  return cells.flatMap(([x, y, z, painted]) => SIDES.flatMap(([nx, ny, nz]) => {
    if (taken.has(`${x + nx},${y + ny},${z + nz}`)) return [];
    // The neck, between the top of the body and the underside of the head, only shows when it looks up.
    const neck = (part === Part.Body && ny === 1 && y > 5) || (part === Part.Head && ny === -1 && painted !== 'o'), color = neck ? 'k' : painted;
    const n = color === 'k' ? 3 : 4, shaded = neck || (part === Part.Head && color === 'w' && nz === 1 && Math.abs(x) < 2 && y < 1);
    return Array.from({ length: n * n }, (_, i): Speck => {
      const u = ((i % n + 0.5) / n - 0.5) * 0.84, v = ((Math.floor(i / n) + 0.5) / n - 0.5) * 0.84;
      return {
        part, color, nx, ny, nz, shaded, size: 0.75 + Math.random() * 0.5, chance: Math.random(),
        x: x + (nx ? nx / 2 : u + loose()), y: y + (ny ? ny / 2 : (nx ? u : v) + loose()), z: z + (nz ? nz / 2 : v + loose()),
      };
    });
  }));
}

let penguin: Speck[] | undefined;
function makePenguin() {
  const beak = [...box([-0.5, 0.5], [1.5], [5, 6], 'o'), ...box([-1.5, 1.5], [1.5], [5], 'o'), ...box([-0.5, 0.5], [0.5], [5], 'o')];
  const flipper = (side: number) => [...box([side * 0.5], [-0.5, -1.5, -2.5, -3.5], [-1, 0, 1], 'k'), ...box([side * 1.5], [-1.5, -2.5, -3.5], [-1, 0, 1], 'k')];
  const foot = box([-1, 0, 1], [0.5], [-1, 0, 1, 2], 'o');
  return [
    ...specks([...solid(BODY, 6), ...box([-0.5, 0.5], [1.5, 2.5], [-5], 'k')], Part.Body), ...specks([...solid(HEAD, 7), ...beak], Part.Head),
    ...specks(flipper(-1), Part.Left), ...specks(flipper(1), Part.Right), ...specks(foot, Part.FootLeft), ...specks(foot, Part.FootRight),
  ];
}

// Rotations as nine numbers, row by row.
type Turn = number[];
const about = {
  x: (a: number): Turn => [1, 0, 0, 0, Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a)],
  y: (a: number): Turn => [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)],
  z: (a: number): Turn => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1],
};
const then = (first: Turn, next: Turn): Turn => first.map((_, i) => {
  const row = i - i % 3, col = i % 3;
  return next[row] * first[col] + next[row + 1] * first[col + 3] + next[row + 2] * first[col + 6];
});

const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const settle = (t: number) => 1 - (1 - t) ** 3;

/** It only falls into place once. Coming back to the page, it is already there. */
let arrived = false;

/**
 * Snow behind the empty chat, and a penguin made of it at the bottom of the page. It looks at the pointer, up at the message
 * box while someone types, and hops when it's pressed. `leaving` blows it all away. It keeps clear of whatever is in `above`.
 */
export function Snow({ above, typing, leaving }: { above: RefObject<HTMLElement | null>; typing: boolean; leaving: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const now = useRef({ typing, leaving });
  useEffect(() => { now.current = { typing, leaving }; }, [typing, leaving]);

  useEffect(() => {
    // Back on a page whose chat already started.
    if (now.current.leaving) return;
    const view = canvas.current!, page = view.parentElement!, ctx = view.getContext('2d')!;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const body = penguin ??= makePenguin();
    const pointer = { x: 0, y: 0, moved: -1e9 };
    let width = 0, height = 0, frame = 0, drawn = 0, started = performance.now() - (arrived || still ? 6000 : 0), left = 0, hopped = -1e9;
    let look = 0, nod = 0, tall = 0, middle = 0;
    let flakes: { x: number; y: number; size: number; speed: number; sway: number; alpha: number }[] = [], drift: { x: number; y: number; size: number; alpha: number }[] = [];
    let depth = new Float32Array(0);

    function resize() {
      const ratio = Math.min(2, devicePixelRatio);
      width = view.clientWidth; height = view.clientHeight;
      view.width = width * ratio; view.height = height * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      flakes = Array.from({ length: Math.round(width * height / 7500) }, () => ({
        x: Math.random() * width, y: Math.random() * height, size: 1.2 + Math.random() * 2, speed: 12 + Math.random() * 22, sway: Math.random() * 7, alpha: 0.15 + Math.random() * 0.35,
      }));
      drift = Array.from({ length: Math.round(width * 1.6) }, () => {
        const x = Math.random() * width, top = height - 15 - 7 * Math.sin(x * 0.006 + 1) - 4 * Math.sin(x * 0.017), down = Math.random() ** 1.5;
        return { x, y: top + down * (height - top), size: 1.2 + Math.random() * 1.2, alpha: (0.3 + Math.random() * 0.5) * (1 - down * 0.5) };
      });
      tall = 0;
      if (still) draw(performance.now());
    }

    function draw(time: number) {
      const t = (time - started) / 1000, dt = Math.min(0.05, (time - drawn) / 1000), gone = left ? (time - left) / 1000 : 0;
      drawn = time;
      if (t > 3 && !left) arrived = true;
      const light = !document.documentElement.classList.contains('dark'), snow = light ? '#1f3a9e' : '#ffffff', faint = light ? 0.45 : 1;
      let color = '';
      const dot = (x: number, y: number, size: number, alpha: number, fill = snow) => {
        if (alpha < 0.01) return;
        if (fill !== color) ctx.fillStyle = color = fill;
        ctx.globalAlpha = Math.min(1, alpha);
        ctx.fillRect(x - size / 2, y - size / 2, size, size);
      };
      ctx.clearRect(0, 0, width, height);
      const calm = 1 - clamp(gone / 0.6);
      for (const f of flakes) dot((f.x + Math.sin(t * 0.6 + f.sway) * 14 + gone * gone * 700) % width, (f.y + t * f.speed) % height, f.size, f.alpha * clamp(t) * calm * faint);

      // Under what's above it when that fits, else beside it, else not at all.
      const top = page.getBoundingClientRect().top, room = height - GROUND - ((above.current?.getBoundingClientRect().bottom ?? top) - top) - 16;
      const beside = room < MIN, size = beside ? 150 : Math.min(MAX, room), place = beside ? width - 108 : width / 2;
      const fits = !beside || width > 1000;
      const ease = tall ? Math.min(1, dt * 6) : 1;
      if (!left) { tall += (size - tall) * ease; middle += (place - middle) * ease; }
      if (fits) stand(t, dt, gone, dot, light, snow);
      for (const d of drift) dot(d.x, d.y, d.size, d.alpha * clamp(t * 1.2 - d.x / width * 0.4) * calm * faint);
    }

    function stand(t: number, dt: number, gone: number, dot: (x: number, y: number, size: number, alpha: number, fill?: string) => void, light: boolean, snow: string) {
      const u = tall / TALL, ground = height - GROUND, watching = drawn - pointer.moved < 4000;
      const facing = -0.42 + Math.sin(t * 0.35) * 0.16, dx = pointer.x - middle, dy = pointer.y - (ground - tall * 0.7);
      const wantLook = now.current.typing ? -facing : watching ? clamp(dx / 420, -1, 1) * 0.85 - facing : Math.sin(t * 0.5) * 0.3;
      const wantNod = now.current.typing ? -0.24 : watching ? clamp(dy / 500, -0.8, 0.5) * 0.45 : 0;
      look += (wantLook - look) * Math.min(1, dt * 5);
      nod += (wantNod - nod) * Math.min(1, dt * 5);
      const hop = (drawn - hopped) / 1000 * 1.7, air = hop < 1 ? Math.sin(Math.max(0, hop) * Math.PI) : 0;
      const breath = Math.sin(t * 2.2), flap = 0.12 + breath * 0.04 + air * 1.4;
      const hello = t > 2.4 && t < 4.6 ? Math.sin((t - 2.4) / 2.2 * Math.PI) * (2.1 + Math.sin(t * 13) * 0.28) : 0;
      const shut = t % 4.3 < 0.13;

      // Where each part is, seen from slightly above.
      const camera = then(about.y(facing), about.x(0.17)), tilt = about.z(Math.sin(t * 0.7) * 0.05), rest = about.x(0);
      const poses: [Turn, number, number, number][] = [
        [rest, 0, 1, 0], [then(then(about.x(nod), about.y(look)), tilt), 0, 7, 0],
        [about.z(-flap), -5, 6.5, 0], [about.z(flap + hello), 5, 6.5, 0], [rest, -2.5, 0, 1], [rest, 2.5, 0, 1],
      ];
      const parts = poses.map(([turn, x, y, z]) => {
        const up = y ? y * (1 + breath * 0.008) + air * 5 : air * 5;
        return { m: then(turn, camera), at: [0, 3, 6].map(r => camera[r] * x + camera[r + 1] * up + camera[r + 2] * z) };
      });

      const span = Math.ceil(tall * 2 / CELL), corner = middle - tall, roof = ground - tall * 1.6;
      if (depth.length !== span * span) depth = new Float32Array(span * span);
      depth.fill(-99);
      const seen: { s: Speck; x: number; y: number; z: number; cell: number; lit: number }[] = [];
      for (const s of body) {
        const { m, at } = parts[s.part];
        const toward = m[6] * s.nx + m[7] * s.ny + m[8] * s.nz;
        if (toward < 0.04 || (s.color === 'x' && s.nz === 1 && !shut && !light)) continue;
        const x = middle + (m[0] * s.x + m[1] * s.y + m[2] * s.z + at[0]) * u, y = ground - u * 0.75 - (m[3] * s.x + m[4] * s.y + m[5] * s.z + at[1]) * u;
        const z = m[6] * s.x + m[7] * s.y + m[8] * s.z + at[2], cell = Math.round((x - corner) / CELL) + Math.round((y - roof) / CELL) * span;
        for (const near of [cell, cell - 1, cell + 1, cell - span, cell + span]) if (depth[near] < z) depth[near] = z;
        seen.push({ s, x, y, z, cell, lit: clamp(0.42 - (m[0] * s.nx + m[1] * s.ny + m[2] * s.nz) * 0.3 + (m[3] * s.nx + m[4] * s.ny + m[5] * s.nz) * 0.35 + toward * 0.35) });
      }

      const reach = drawn - pointer.moved < 1500 ? 46 : 0;
      for (const { s, x: homeX, y: homeY, z, cell, lit } of seen) {
        if (depth[cell] > z + 0.95) continue;
        const { color, chance } = s, eye = color === 'x' && s.nz === 1 && !shut, white = color === 'w' || (color === 'x' && !eye);
        const base = eye ? 1.6 : s.shaded ? 0.24 : light ? white ? 0.26 : color === 'k' ? 0.95 : 0.7 : white ? 0.88 : color === 'o' ? s.part === Part.Head ? 1.5 : 0.9 : 0.5;
        const size = (white ? 1.84 : color === 'o' ? 2.04 : 1.6) * u / 17.4 * s.size;
        let x = homeX, y = homeY, alpha = base * mix(0.42, 1.05, lit);
        const p = settle(clamp((t - 0.15 - (ground - homeY) / tall * 0.9 - chance * 0.5) / 1.1));
        if (p < 1) {
          x = mix(homeX + Math.sin(chance * 7 + t * 2) * 120 * (1 - p) + (chance - 0.5) * width * 0.5, homeX, p);
          y = mix(homeY - 260 - chance * 260, homeY, p);
          alpha *= p;
        }
        const away = Math.hypot(x - pointer.x, y - pointer.y);
        if (away < reach) {
          const push = (1 - away / reach) ** 2 * 15 / (away || 1);
          x += (x - pointer.x) * push;
          y += (y - pointer.y) * push;
        }
        // A gust from the left.
        const blown = clamp((gone - (homeX - middle + tall / 2) / tall * 0.2 - chance * 0.2) / 0.65) ** 2;
        x += blown * (300 + chance * 420);
        y -= blown * (40 + chance * 180) + Math.sin(blown * 6 + chance * 7) * 16 * blown;
        dot(x, y, size, alpha * (1 - blown), eye ? '#0b0f1e' : light && color === 'o' ? '#ff8a2b' : snow);
      }
    }

    function tick(time: number) {
      if (now.current.leaving && !left) { left = time; arrived = false; }
      if (left && time - left > 1300) return ctx.clearRect(0, 0, width, height);
      frame = requestAnimationFrame(tick);
      // Half the frames are enough while nothing much happens.
      const lively = left || time - started < 5000 || time - pointer.moved < 1500 || time - hopped < 800;
      if (lively || time - drawn > 30) draw(time);
    }
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      const { left: x, top: y } = view.getBoundingClientRect();
      Object.assign(pointer, { x: event.clientX - x, y: event.clientY - y, moved: performance.now() });
    };
    const onPress = (event: PointerEvent) => {
      const { left: x, top: y } = view.getBoundingClientRect();
      if (Math.abs(event.clientX - x - middle) < tall / 2 && event.clientY - y > height - GROUND - tall && !(event.target as Element).closest('a, button, form')) hopped = performance.now();
    };

    const resized = new ResizeObserver(resize);
    resized.observe(view);
    if (still && above.current) resized.observe(above.current);
    const themed = new MutationObserver(() => { if (still) draw(performance.now()); });
    themed.observe(document.documentElement, { attributeFilter: ['class'] });
    if (!still) {
      frame = requestAnimationFrame(tick);
      window.addEventListener('pointermove', onMove);
      page.addEventListener('pointerdown', onPress);
    }
    return () => {
      cancelAnimationFrame(frame);
      resized.disconnect();
      themed.disconnect();
      window.removeEventListener('pointermove', onMove);
      page.removeEventListener('pointerdown', onPress);
    };
  }, [above]);

  return <canvas ref={canvas} aria-hidden className="pointer-events-none absolute inset-0 -z-10 size-full motion-reduce:data-leaving:hidden" data-leaving={leaving || undefined} />;
}
