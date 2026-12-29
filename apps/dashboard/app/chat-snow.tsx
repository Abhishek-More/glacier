import { useEffect, useRef, type RefObject } from 'react';

// The landing page's penguin, block for block (apps/landing/src/desk/penguin.js), made of specks of snow.
// One row per layer from the top. k: navy, w: white, x: eye, o: orange
const HEAD = ['kkkkkk', 'kkkkkkkk', 'kkwwkkwwkk', 'kwwwwwwwwk', 'kwxwwwwxwk', 'kwwwwwwwwk', 'kwwwwwwwwk'];
const BODY = ['kwwwwwwwwk', 'kwwwwwwwwk', 'kwwwwwwwwk', 'kwwwwwwwwk', 'kwwwwwwk', 'kkwwwwkk'];
const SIDES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const TALL = 14.4, WIDE = 14; // blocks, with a little air: how tall the penguin is, and how wide the igloo
/** Pixels: the most and the least the penguin's height and the igloo's width can be, and how far both stand from the bottom. */
const MAX = 210, MAX_WIDE = 250, MIN = 100, GROUND = 20;
const COLUMN = 720; // the message box, and what's under it
const CELL = 3.2; // pixels per cell of the depth grid that hides the far side

type Cell = [x: number, y: number, z: number, color: string];
type Speck = { part: number; color: string; x: number; y: number; z: number; nx: number; ny: number; nz: number; shaded: boolean; size: number; chance: number };
enum Part { Body, Head, Left, Right, FootLeft, FootRight, Igloo }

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
    const n = part === Part.Igloo ? 5 : color === 'k' ? 3 : 4, shaded = neck || (part === Part.Head && color === 'w' && nz === 1 && Math.abs(x) < 2 && y < 1);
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

let igloo: Speck[] | undefined;
/** A dome of snow blocks, with a doorway you can see into. */
function makeIgloo() {
  const steps = Array.from({ length: 14 }, (_, i) => i - 6.5), cells: Cell[] = [];
  for (const x of steps) for (let y = 0.5; y < 7; y++) for (const z of [...steps, 7.5, 8.5]) {
    const across = Math.abs(x), dome = x * x + y * y * 0.9 + z * z < 41;
    const porch = z > 0 && z < 8 && across < 3 && y < (across < 2 ? 5 : 4);
    const door = z > 3 && across < 2 && y < (across < 1 ? 4 : 3);
    if ((dome || porch) && !door) cells.push([x, y, z, 'w']);
  }
  // Leaves out what faces the inside of the doorway, so it stays dark.
  return specks(cells, Part.Igloo).filter(s => !(s.z > 2.9 && Math.abs(s.x) < 2.1 && s.y < 4.1 && s.z < 7.9));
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

/** A speck in its place on the page. `lit` is how much light it catches. */
type Placed = { s: Speck; x: number; y: number; lit: number };
type Pose = { turn: Turn; at: [x: number, y: number, z: number] };

/** Puts specks on the page, `unit` pixels to a block, around `middle` and standing on `ground`. Leaves out the ones something hides. */
function project(list: Speck[], poses: Partial<Record<Part, Pose>>, camera: Turn, unit: number, middle: number, ground: number): Placed[] {
  const parts = Object.fromEntries(Object.entries(poses).map(([part, { turn, at: [x, y, z] }]) =>
    [part, { m: then(turn, camera), at: [0, 3, 6].map(r => camera[r] * x + camera[r + 1] * y + camera[r + 2] * z) }]));
  // Room for a hop and raised flippers.
  const reach = unit * 18, span = Math.ceil(reach * 2 / CELL), depth = new Float32Array(span * span).fill(-99);
  const seen: (Placed & { z: number; cell: number })[] = [];
  for (const s of list) {
    const { m, at } = parts[s.part];
    const toward = m[6] * s.nx + m[7] * s.ny + m[8] * s.nz;
    if (toward < 0.04) continue;
    const x = middle + (m[0] * s.x + m[1] * s.y + m[2] * s.z + at[0]) * unit, y = ground - unit * 0.75 - (m[3] * s.x + m[4] * s.y + m[5] * s.z + at[1]) * unit;
    const z = m[6] * s.x + m[7] * s.y + m[8] * s.z + at[2], cell = Math.round((x - middle + reach) / CELL) + Math.round((y - ground + reach * 1.7) / CELL) * span;
    for (const near of [cell, cell - 1, cell + 1, cell - span, cell + span]) if (depth[near] < z) depth[near] = z;
    seen.push({ s, x, y, z, cell, lit: clamp(0.42 - (m[0] * s.nx + m[1] * s.ny + m[2] * s.nz) * 0.3 + (m[3] * s.nx + m[4] * s.ny + m[5] * s.nz) * 0.35 + toward * 0.35) });
  }
  return seen.filter(({ z, cell }) => depth[cell] <= z + 0.95);
}

/**
 * Snow behind the empty chat, with an igloo and a penguin made of it in the bottom corners. The penguin looks at the pointer,
 * up at the message box while someone types, and hops when it's pressed. `leaving` takes it all down with the message box,
 * fading on the way. Both keep clear of whatever is in `above`.
 */
export function Snow({ above, typing, leaving }: { above: RefObject<HTMLElement | null>; typing: boolean; leaving: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const now = useRef({ typing, leaving });
  useEffect(() => { now.current = { typing, leaving }; }, [typing, leaving]);

  useEffect(() => {
    // Back on a page whose chat already started.
    if (now.current.leaving) return;
    const view = canvas.current!, page = view.parentElement!, ctx = view.getContext('2d')!, box = page.querySelector('form')!;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const body = penguin ??= makePenguin(), house = igloo ??= makeIgloo();
    const pointer = { x: 0, y: 0, moved: -1e9 };
    const started = performance.now() - (arrived || still ? 6000 : 0);
    let width = 0, height = 0, frame = 0, drawn = 0, left = 0, hopped = -1e9;
    let look = 0, nod = 0, tall = 0, wide = 0, middle = 0, boxAt = 0;
    let flakes: { x: number; y: number; size: number; speed: number; sway: number; alpha: number }[] = [];
    let drift: { x: number; y: number; size: number; alpha: number; phase: number; glint: boolean }[] = [];
    /** The igloo never moves, so it's only worked out again when its size changes. */
    let built: { wide: number; specks: Placed[] } = { wide: 0, specks: [] };

    function resize() {
      const ratio = Math.min(2, devicePixelRatio);
      width = view.clientWidth; height = view.clientHeight;
      view.width = width * ratio; view.height = height * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      flakes = Array.from({ length: Math.round(width * height / 7500) }, () => ({
        x: Math.random() * width, y: Math.random() * height, size: 1.2 + Math.random() * 2, speed: 12 + Math.random() * 22, sway: Math.random() * 7, alpha: 0.15 + Math.random() * 0.35,
      }));
      drift = Array.from({ length: Math.round(width * 1.6) }, (_, i) => {
        const x = Math.random() * width, top = height - 15 - 7 * Math.sin(x * 0.006 + 1) - 4 * Math.sin(x * 0.017), down = Math.random() ** 1.5;
        return { x, y: top + down * (height - top), size: 1.2 + Math.random() * 1.2, alpha: (0.3 + Math.random() * 0.5) * (1 - down * 0.5), phase: Math.random() * 7, glint: i % 14 === 0 };
      });
      tall = wide = built.wide = 0;
      if (still) draw(performance.now());
    }

    function draw(time: number) {
      const t = (time - started) / 1000, dt = Math.min(0.05, (time - drawn) / 1000);
      drawn = time;
      if (t > 3 && !left) arrived = true;
      const light = !document.documentElement.classList.contains('dark'), snow = light ? '#1f3a9e' : '#ffffff', faint = light ? 0.45 : 1;
      let color = '';
      const bar = (x: number, y: number, w: number, h: number, alpha: number, fill = snow) => {
        if (alpha < 0.01) return;
        if (fill !== color) ctx.fillStyle = color = fill;
        ctx.globalAlpha = Math.min(1, alpha);
        ctx.fillRect(x - w / 2, y - h / 2, w, h);
      };
      const ground = height - GROUND, near = time - pointer.moved < 1500 ? 46 : 0;
      /** One speck of something standing on the ground, on its way down at first and pushed aside by the pointer. */
      const speck = ({ s: { chance }, x: homeX, y: homeY }: Placed, size: number, alpha: number, fill?: string) => {
        let x = homeX, y = homeY;
        const p = settle(clamp((t - 0.15 - (ground - homeY) / MAX * 0.9 - chance * 0.5) / 1.1));
        if (p < 1) {
          x = mix(homeX + Math.sin(chance * 7 + t * 2) * 120 * (1 - p) + (chance - 0.5) * width * 0.4, homeX, p);
          y = mix(homeY - 260 - chance * 260, homeY, p);
        }
        const away = Math.hypot(x - pointer.x, y - pointer.y);
        if (away < near) {
          const push = (1 - away / near) ** 2 * 15 / (away || 1);
          x += (x - pointer.x) * push;
          y += (y - pointer.y) * push;
        }
        bar(x, y, size, size, alpha * p, fill);
      };

      ctx.clearRect(0, 0, width, height);
      for (const f of flakes) bar((f.x + Math.sin(t * 0.6 + f.sway) * 14 + width) % width, (f.y + t * f.speed) % height, f.size, f.size, f.alpha * clamp(t) * faint);

      // Each has its corner: as big as fits beside the middle column, or under what's in it when that leaves more.
      if (!left) {
        const top = page.getBoundingClientRect().top, room = ground - ((above.current?.getBoundingClientRect().bottom ?? top) - top) - 16;
        const margin = width < 640 ? 8 : 24, beside = (width - COLUMN) / 2 - margin - 12, ease = tall ? Math.min(1, dt * 6) : 1;
        tall += (Math.min(MAX, Math.max(beside, room), width * 0.38) - tall) * ease;
        wide += (Math.min(MAX_WIDE, Math.max(beside, room * 1.6), width * 0.48) - wide) * ease;
        middle = width - margin - tall * 0.52;
        if (Math.abs(wide - built.wide) > 0.5) {
          built = { wide, specks: project(house, { [Part.Igloo]: { turn: about.x(0), at: [0, 0, 0] } }, then(about.y(0.55), about.x(0.17)), wide / WIDE, margin + wide / 2, ground + 4) };
        }
      }
      if (wide > MIN) for (const at of built.specks) speck(at, wide / WIDE * 0.105 * at.s.size, (light ? 0.5 : 0.72) * mix(0.3, 1.05, at.lit));
      if (tall > MIN) stand(t, dt, light, speck);

      for (const d of drift) {
        const alpha = d.alpha * clamp(t * 1.2 - d.x / width * 0.4) * faint * (0.8 + 0.2 * Math.sin(t * 1.4 + d.phase * 3));
        bar(d.x, d.y, d.size, d.size, alpha);
        // A few catch the light now and then, more often around the pointer.
        if (!d.glint || t < 1.5) continue;
        const flash = Math.sin(t * (Math.abs(d.x - pointer.x) < 90 && near ? 2.4 : 0.9) + d.phase * 9) ** 24, arm = 4 + d.size * 4;
        bar(d.x, d.y, arm * flash, 0.9, flash);
        bar(d.x, d.y, 0.9, arm * flash, flash);
        bar(d.x, d.y, 2.4, 2.4, flash);
      }
    }

    function stand(t: number, dt: number, light: boolean, speck: (at: Placed, size: number, alpha: number, fill?: string) => void) {
      const ground = height - GROUND, watching = drawn - pointer.moved < 4000;
      // Turned towards the rest of the page.
      const facing = -0.5 + Math.sin(t * 0.35) * 0.14, dx = pointer.x - middle, dy = pointer.y - (ground - tall * 0.7);
      const wantLook = now.current.typing ? -0.7 - facing : watching ? clamp(dx / 420, -1, 1) * 0.85 - facing : Math.sin(t * 0.5) * 0.3;
      const wantNod = now.current.typing ? -0.2 : watching ? clamp(dy / 500, -0.8, 0.5) * 0.45 : 0;
      look += (wantLook - look) * Math.min(1, dt * 5);
      nod += (wantNod - nod) * Math.min(1, dt * 5);
      const hop = (drawn - hopped) / 1000 * 1.7, air = hop < 1 ? Math.sin(Math.max(0, hop) * Math.PI) * 5 : 0;
      const breath = Math.sin(t * 2.2), lift = 1 + breath * 0.008, flap = 0.12 + breath * 0.04 + air * 0.28;
      const hello = t > 2.4 && t < 4.6 ? Math.sin((t - 2.4) / 2.2 * Math.PI) * (2.1 + Math.sin(t * 13) * 0.28) : 0;
      const shut = t % 4.3 < 0.13, rest = about.x(0), unit = tall / TALL;

      const placed = project(body, {
        [Part.Body]: { turn: rest, at: [0, lift + air, 0] },
        [Part.Head]: { turn: then(then(about.x(nod), about.y(look)), about.z(Math.sin(t * 0.7) * 0.05)), at: [0, 7 * lift + air, 0] },
        [Part.Left]: { turn: about.z(-flap), at: [-5, 6.5 * lift + air, 0] },
        [Part.Right]: { turn: about.z(flap + hello), at: [5, 6.5 * lift + air, 0] },
        [Part.FootLeft]: { turn: rest, at: [-2.5, air, 1] },
        [Part.FootRight]: { turn: rest, at: [2.5, air, 1] },
      }, then(about.y(facing), about.x(0.17)), unit, middle, ground);
      for (const at of placed) {
        const { color, nz, shaded, part, size } = at.s, eye = color === 'x' && nz === 1 && !shut, white = color === 'w' || (color === 'x' && !eye);
        // On black, an eye is a gap in the snow.
        if (eye && !light) continue;
        const base = eye ? 1.6 : shaded ? 0.24 : light ? white ? 0.26 : color === 'k' ? 0.95 : 0.7 : white ? 0.88 : color === 'o' ? part === Part.Head ? 1.5 : 0.9 : 0.5;
        speck(at, (white ? 0.106 : color === 'o' ? 0.117 : 0.092) * unit * size, base * mix(0.42, 1.05, at.lit), eye ? '#0b0f1e' : light && color === 'o' ? '#ff8a2b' : undefined);
      }
    }

    function tick(time: number) {
      if (now.current.leaving && !left) { left = time; arrived = false; }
      const at = box.getBoundingClientRect().bottom;
      if (left) {
        // As far down as the message box has come. It has a bit less than half the page to go.
        const gone = clamp((at - boxAt) / (height * 0.43));
        if (gone === 1 || time - left > 500) return ctx.clearRect(0, 0, width, height);
        view.style.translate = `0 ${at - boxAt}px`;
        view.style.opacity = String(1 - gone);
      } else boxAt = at;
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
