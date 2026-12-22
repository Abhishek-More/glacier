import { useId } from 'react';

// Stick-figure pickleball player in the Paddle IQ house style. Units: feet at y=0, x=0 centre,
// head top ≈ y=-400 standing (ready stance crouches ~14 lower). Paddle on viewer's right.
// Phase 0..1 per beat, contact at 0.5. Pure function of props: no timers, no randomness.

export type PaddlePose = 'ready' | 'swing' | 'reach' | 'jump' | 'protest' | 'celebrate' | 'follow' | 'fall';

type Rig = {
	px: number; py: number; pa: number; // paddle face centre (world) + angle (deg, 0 = up, + = clockwise)
	lx: number; ly: number; // free (viewer-left) hand
	lfx: number; lfy: number; lfa: number; // left ankle + toe-down angle
	rfx: number; rfy: number; rfa: number; // right ankle
	crouch: number; lean: number; bx: number; head: number; tilt: number; // tilt pivots on right foot
};
type P = [number, number];
type Ease = 'io' | 'in' | 'out';

const INK = '#111318';
const TAU = Math.PI * 2;
const FACE = 80; // grip -> paddle face centre
const ARM = 72;
const LEG = 66;

const READY: Rig = {
	px: 140, py: -215, pa: 15, lx: -95, ly: -168,
	lfx: -48, lfy: -12, lfa: 0, rfx: 48, rfy: -12, rfa: 0,
	crouch: 14, lean: 0, bx: 0, head: 0, tilt: 0,
};
const FIELDS = Object.keys(READY) as (keyof Rig)[];
const EASE: Record<Ease, (t: number) => number> = {
	io: (t) => t * t * (3 - 2 * t),
	in: (t) => t * t,
	out: (t) => 1 - (1 - t) * (1 - t),
};

const SWING_END: Partial<Rig> = { px: -80, py: -255, pa: -68, lean: 4, bx: 6, crouch: 16, lx: -80, ly: -150, rfa: 18, lfx: -52, rfx: 54 };
const PROTEST: Partial<Rig> = { px: 150, py: -305, pa: -8, lx: -125, ly: -255, lean: -3, crouch: 10 };
const CHEER: Partial<Rig> = { px: 110, py: -400, pa: 12, lx: -105, ly: -300, crouch: 8, head: -4 };
const REST: Partial<Rig> = { px: 128, py: -262, pa: -12, crouch: 8 };
const TOPPLE: Partial<Rig> = { bx: 40, crouch: 40, lean: 16, rfx: 125, lfx: -70, lfy: -70, lfa: 45, px: 215, py: -115, pa: 105, lx: -80, ly: -285, head: 12, tilt: 30 };

const RAW: Record<PaddlePose, [number, Partial<Rig>, Ease?][]> = {
	ready: [[0, {}], [0.4, { crouch: 8, py: -222 }], [0.5, { crouch: 26, lfx: -56, rfx: 56, py: -205 }, 'in'], [0.64, {}, 'out'], [1, {}]],
	swing: [
		[0, {}],
		[0.3, { px: 172, py: -115, pa: 125, lean: -6, bx: -6, crouch: 22, lx: -105, ly: -215, head: -3, lfx: -52, rfx: 54 }],
		[0.5, { px: 155, py: -190, pa: 35, lean: 8, bx: 8, crouch: 18, lx: -115, ly: -185, rfa: 10, lfx: -52, rfx: 54 }, 'in'],
		[0.68, SWING_END, 'out'],
		[0.85, { px: 90, py: -250, pa: 0, lfx: -50, rfx: 52 }],
		[1, {}],
	],
	reach: [
		[0, {}],
		[0.3, { bx: 20, crouch: 30, lean: 10, rfx: 100, rfa: -12, px: 190, py: -165, pa: 58, lx: -110, ly: -225 }],
		[0.5, { bx: 32, crouch: 46, lean: 18, rfx: 125, lfx: -45, lfa: 14, px: 205, py: -130, pa: 70, lx: -105, ly: -255, head: 6 }],
		[0.66, { bx: 30, crouch: 44, lean: 16, rfx: 125, lfx: -45, lfa: 14, px: 212, py: -142, pa: 52, lx: -102, ly: -248, head: 4 }],
		[0.86, { bx: 8, crouch: 24, lean: 4, rfx: 70, px: 160, py: -200, pa: 25 }],
		[1, {}],
	],
	jump: [
		[0, {}],
		[0.25, { crouch: 48, lean: -3, px: 150, py: -120, pa: 110, lx: -110, ly: -125, lfx: -56, rfx: 56 }],
		[0.38, { crouch: -4, lean: 2, px: 140, py: -300, pa: -15, lx: -120, ly: -300, lfx: -40, lfy: -20, lfa: 30, rfx: 40, rfy: -20, rfa: 30 }, 'out'],
		[0.5, { crouch: 8, lean: 6, px: 155, py: -190, pa: 40, lx: -125, ly: -235, lfx: -38, lfy: -60, lfa: 35, rfx: 52, rfy: -38, rfa: 22 }, 'in'],
		[0.65, { crouch: 6, lean: 4, px: 50, py: -140, pa: 140, lx: -110, ly: -200, lfx: -40, lfy: -50, lfa: 25, rfx: 48, rfy: -34, rfa: 18 }, 'out'],
		[0.8, { crouch: 44, lean: 2, px: 130, py: -185, pa: 30, lx: -112, ly: -170, lfx: -54, rfx: 54 }],
		[1, {}],
	],
	protest: [[0, {}], [0.14, PROTEST], [0.5, { px: 160, py: -335, pa: -10, lx: -140, ly: -298, lean: 6, crouch: 4, head: 6 }], [0.86, PROTEST], [1, {}]],
	celebrate: [[0, {}], [0.15, CHEER], [0.5, { px: 100, py: -430, pa: 6, lx: -110, ly: -330, crouch: 0, head: 4 }], [0.85, CHEER], [1, {}]],
	follow: [
		[0, SWING_END],
		[0.25, { ...REST, lx: -92, ly: -172 }],
		[0.38, { ...REST, crouch: 10, lx: -92, ly: -150 }],
		[0.45, { ...REST, crouch: 6, lx: -96, ly: -215 }, 'out'],
		[0.8, { ...REST, lx: -96, ly: -215 }],
		[0.88, { ...REST, crouch: 10, lx: -92, ly: -160 }, 'out'],
		[1, { ...REST, lx: -92, ly: -172 }],
	],
	fall: [
		[0, {}],
		[0.3, { bx: 20, crouch: 34, lean: 14, rfx: 105, px: 185, py: -170, pa: 55, lx: -100, ly: -235, head: 4 }],
		[0.5, { bx: 34, crouch: 44, lean: 22, rfx: 125, lfx: -30, lfa: 25, px: 205, py: -150, pa: 75, lx: -85, ly: -270, head: 8 }, 'in'],
		[0.68, TOPPLE, 'out'],
		[0.78, { ...TOPPLE, tilt: 22, lfy: -50 }],
		[0.9, { ...TOPPLE, tilt: 27, lfy: -62 }],
		[1, {}],
	],
};
const KEYS = Object.fromEntries(
	Object.entries(RAW).map(([pose, keys]) => [pose, keys.map(([t, r, e]) => [t, { ...READY, ...r }, e ?? 'io'] as const)]),
) as Record<PaddlePose, (readonly [number, Rig, Ease])[]>;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => EASE.io(clamp01((x - a) / (b - a)));
const during = (p: number, a: number, b: number) => smooth(a, a + 0.08, p) * (1 - smooth(b - 0.08, b, p));
const inside = (p: number, a: number, b: number) => p >= a && p <= b;

function rigAt(pose: PaddlePose, phase: number): Rig {
	const p = clamp01(phase);
	const keys = KEYS[pose];
	const i = Math.max(1, keys.findIndex(([t]) => t >= p));
	const [t0, a] = keys[i - 1];
	const [t1, b, e] = keys[i];
	const k = EASE[e](clamp01((p - t0) / (t1 - t0)));
	const r = {} as Rig;
	for (const f of FIELDS) r[f] = a[f] + (b[f] - a[f]) * k;

	r.crouch += Math.sin(p * TAU * 2) * 2; // breathing
	if (pose === 'ready') {
		r.bx += Math.sin(p * TAU) * 5;
		r.pa += Math.sin(p * TAU * 2) * 4;
	} else if (pose === 'protest') {
		const w = during(p, 0.1, 0.9), s = Math.sin(p * TAU * 4), stomp = Math.max(0, Math.sin(p * TAU * 3));
		r.py += s * 16 * w;
		r.ly -= s * 16 * w;
		r.head += s * 5 * w;
		r.rfy -= stomp * 20 * w;
		r.rfa -= stomp * 18 * w;
	} else if (pose === 'celebrate') {
		const w = during(p, 0.1, 0.9), s = Math.sin(p * TAU * 3);
		r.py += s * 22 * w;
		r.ly += s * 18 * w;
		r.crouch += (1 + s) * 7 * w;
		r.head += Math.sin(p * TAU * 1.5) * 5 * w;
	} else if (pose === 'follow') {
		r.pa += Math.sin(p * TAU * 2) * 5 * during(p, 0.2, 1.1);
	} else if (pose === 'fall') {
		const w = during(p, 0.5, 0.92), a = p * TAU * 3; // windmilling free arm
		r.lx += Math.cos(a) * 35 * w;
		r.ly += Math.sin(a) * 35 * w;
	}
	return r;
}

const rot = ([x, y]: P, deg: number): P => {
	const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
	return [x * c - y * s, x * s + y * c];
};

// Two-bone IK; side picks which way the middle joint bends. Unreachable targets stretch the lower bone.
function joint(a: P, b: P, l1: number, l2: number, side: number): P {
	const dx = b[0] - a[0], dy = b[1] - a[1];
	const D = Math.hypot(dx, dy) || 1e-3;
	const d = Math.min(D, l1 + l2 - 1e-3);
	const ux = dx / D, uy = dy / D;
	const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
	const h = Math.sqrt(Math.max(0, l1 * l1 - along * along)) * side;
	return [a[0] + ux * along - uy * h, a[1] + uy * along + ux * h];
}

type Eyes = 'open' | 'wide' | 'squint' | 'happy' | 'closed' | 'wink';
type Brows = 'focus' | 'angry' | 'raised' | 'worried';
type Mouth = 'flat' | 'smile' | 'grin' | 'o' | 'shout' | 'grit';
type Face = { eyes: Eyes; brows: Brows; mouth: Mouth; open: number; lx: number; ly: number; blush: number; anger: number; sweat: number };

function faceAt(pose: PaddlePose, p: number, ballY: number): Face {
	const f: Face = { eyes: 'open', brows: 'focus', mouth: 'flat', open: 1, lx: 3, ly: 0, blush: 0, anger: 0, sweat: 0 };
	if (pose === 'swing') {
		Object.assign(f, { lx: 5, ly: 2, eyes: inside(p, 0.42, 0.6) ? 'squint' : 'open', brows: inside(p, 0.4, 0.62) ? 'angry' : 'focus' });
		f.mouth = inside(p, 0.4, 0.62) ? 'grit' : p > 0.75 ? 'smile' : 'flat';
	} else if (pose === 'reach') {
		Object.assign(f, { eyes: 'wide', brows: 'raised', lx: 6, ly: 4, sweat: during(p, 0.25, 0.95) });
		if (inside(p, 0.3, 0.8)) Object.assign(f, { mouth: 'o', open: 0.6 + 0.4 * during(p, 0.3, 0.8) });
	} else if (pose === 'jump') {
		f.lx = 5;
		f.ly = p < 0.5 ? -3 : 2;
		if (inside(p, 0.3, 0.45)) Object.assign(f, { eyes: 'wide', mouth: 'o', open: 0.8 });
		else if (inside(p, 0.45, 0.62)) Object.assign(f, { eyes: 'squint', brows: 'angry', mouth: 'grit' });
	} else if (pose === 'protest') {
		Object.assign(f, { eyes: 'squint', brows: 'angry', mouth: 'shout', lx: 0, open: 0.55 + 0.45 * Math.abs(Math.sin(p * TAU * 4)), anger: during(p, 0.05, 0.95) });
	} else if (pose === 'celebrate') {
		Object.assign(f, { eyes: 'happy', brows: 'raised', mouth: 'grin', lx: 0, blush: 1 });
	} else if (pose === 'follow') {
		Object.assign(f, { eyes: inside(p, 0.45, 0.88) ? 'wink' : 'open', brows: 'raised', mouth: 'smile', blush: 0.6, lx: -3 });
		f.ly = Math.max(-6, Math.min(3, (ballY + 347) / 25));
	} else if (pose === 'fall') {
		Object.assign(f, { eyes: 'wide', brows: 'worried', mouth: p < 0.55 ? 'o' : 'shout', open: p < 0.55 ? 0.6 : 0.85, lx: 6, ly: 6, sweat: during(p, 0.35, 1) });
	}
	const blink = inside(p, 0.16, 0.19) || inside(p, 0.83, 0.86);
	if (blink && !inside(p, 0.35, 0.65) && (f.eyes === 'open' || f.eyes === 'wide' || f.eyes === 'squint')) f.eyes = 'closed';
	return f;
}

const BROWS: Record<Brows, (s: number) => string> = {
	focus: (s) => `M ${27 * s} -22 L ${9 * s} -16`,
	angry: (s) => `M ${28 * s} -27 L ${8 * s} -14`,
	raised: (s) => `M ${27 * s} -22 Q ${18 * s} -31 ${9 * s} -25`,
	worried: (s) => `M ${27 * s} -16 L ${9 * s} -26`,
};

function Eye({ kind, x, y }: { kind: Eyes; x: number; y: number }) {
	if (kind === 'closed') return <path d={`M ${x - 7} ${y} Q ${x} ${y + 4} ${x + 7} ${y}`} stroke={INK} strokeWidth={4} fill="none" strokeLinecap="round" />;
	if (kind === 'happy') return <path d={`M ${x - 8} ${y + 3} Q ${x} ${y - 9} ${x + 8} ${y + 3}`} stroke={INK} strokeWidth={4.5} fill="none" strokeLinecap="round" />;
	if (kind === 'squint') return <path d={`M ${x - 7} ${y - 3} L ${x + 7} ${y - 3} Q ${x + 6} ${y + 8} ${x} ${y + 8} Q ${x - 6} ${y + 8} ${x - 7} ${y - 3} Z`} fill={INK} />;
	const big = kind === 'wide' ? 1.3 : 1;
	return (
		<g>
			<ellipse cx={x} cy={y} rx={5.5 * big} ry={8 * big} fill={INK} />
			<circle cx={x + 1.6 * big} cy={y - 3 * big} r={1.9 * big} fill="#fff" />
		</g>
	);
}

function MouthShape({ kind, open }: { kind: Mouth; open: number }) {
	const line = { stroke: INK, strokeWidth: 4.5, fill: 'none', strokeLinecap: 'round' as const };
	if (kind === 'flat') return <path d="M -8 0 L 8 0" {...line} />;
	if (kind === 'smile') return <path d="M -13 -3 Q 0 10 13 -3" {...line} />;
	if (kind === 'o') return <ellipse rx={6 * open + 2} ry={9 * open + 2} fill="#3b1014" stroke={INK} strokeWidth={3.5} />;
	if (kind === 'grit') {
		return (
			<g stroke={INK} strokeWidth={3}>
				<rect x={-12} y={-5} width={24} height={10} rx={4} fill="#fff" strokeWidth={3.5} />
				<path d="M -12 0 L 12 0 M -4 -5 L -4 5 M 4 -5 L 4 5" />
			</g>
		);
	}
	if (kind === 'grin') {
		return (
			<g>
				<path d="M -16 -4 Q 0 24 16 -4 Z" fill="#4a1418" />
				<ellipse cy={9} rx={7} ry={3.5} fill="#ff7c8c" />
				<path d="M -15 -4 L 15 -4 L 13 1 L -13 1 Z" fill="#fff" />
				<path d="M -16 -4 Q 0 24 16 -4 Z" fill="none" stroke={INK} strokeWidth={4} strokeLinejoin="round" />
			</g>
		);
	}
	const ry = 4 + 10 * open; // shout
	return (
		<g>
			<ellipse cy={ry - 6} rx={12} ry={ry} fill="#3b1014" stroke={INK} strokeWidth={4} />
			<path d={`M -9 ${-4} L 9 ${-4}`} stroke="#fff" strokeWidth={3.5} strokeLinecap="round" />
		</g>
	);
}

const PIP = {
	shirt: ['#6a97ff', '#2f63f0', '#1a3cae'],
	band: '#d6f33a', bandDark: '#8fae0c', stripe: '#f7ffc2',
	paddle: ['#5b88ff', '#2450e0', '#132c94'], paddleStripe: '#d6f33a',
};
const RIVAL = {
	shirt: ['#ffa07a', '#ff6a3d', '#c73f18'],
	band: '#ff7a2e', bandDark: '#b83c15', stripe: '#ffe27a',
	paddle: ['#ff767b', '#e8343f', '#931522'], paddleStripe: '#ffffff',
};
const PADDLE_FACE = 'M -24 -28 L 24 -28 L 38 -42 L 38 -116 L 26 -132 L -26 -132 L -38 -116 L -38 -42 Z';
const TORSO = 'M -24 -131 L -48 -124 C -45 -106 -40 -98 -42 -86 L -38 -18 Q 0 -12 38 -18 L 42 -86 C 40 -98 45 -106 48 -124 L 24 -131 Q 0 -112 -24 -131 Z';
const LIMB = { stroke: INK, strokeWidth: 9, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
const pts = (...p: P[]) => p.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

function Shoe({ at, angle, side }: { at: P; angle: number; side: number }) {
	return (
		<g transform={`translate(${at[0]} ${at[1]}) rotate(${angle * side}) scale(${side} 1)`} strokeLinejoin="round">
			<path d="M -14 -11 L 4 -15 L 12 -7 L 31 -1 Q 38 2 37 8 L -16 8 L -17 -1 Z" fill="#f4e11c" stroke={INK} strokeWidth={3.5} />
			<path d="M -16 7 L 37 7 L 36 13 L -15 13 Z" fill="#2b2f3a" stroke={INK} strokeWidth={3} />
			<path d="M 5 -6 L 12 5 M 14 -3 L 21 6" stroke={INK} strokeWidth={3.5} strokeLinecap="round" />
			<path d="M -10 -8 L 2 -11" stroke="#fffbd0" strokeWidth={2.5} strokeLinecap="round" />
		</g>
	);
}

export function PaddlePlayer({ rival, pose, phase }: { rival: boolean; pose: PaddlePose; phase: number }) {
	const id = useId().replace(/[^\w-]/g, '');
	const c = rival ? RIVAL : PIP;
	const p = clamp01(phase);
	const r = rigAt(pose, p);

	// World joints. Upper body rotates by `lean` around the pelvis pivot.
	const piv: P = [r.bx, -150 + r.crouch];
	const body = (pt: P): P => {
		const [x, y] = rot(pt, r.lean);
		return [x + piv[0], y + piv[1]];
	};
	const sL = body([-46, -112]), sR = body([46, -112]);
	const hipL = body([-22, 14]), hipR = body([22, 14]);
	const fL: P = [r.lfx, r.lfy], fR: P = [r.rfx, r.rfy];
	const kL = joint(hipL, fL, LEG, LEG, 1), kR = joint(hipR, fR, LEG, LEG, -1);
	const pr = (r.pa * Math.PI) / 180;
	const grip: P = [r.px - FACE * Math.sin(pr), r.py + FACE * Math.cos(pr)];
	const free: P = [r.lx, r.ly];
	const eR = joint(sR, grip, ARM, ARM, 1), eL = joint(sL, free, ARM, ARM, -1);

	// Follow pose: toss own ball from the free hand (.45 release, .8 catch).
	const tossT = clamp01((p - 0.45) / 0.35);
	const tossing = pose === 'follow' && p > 0.45 && p < 0.8;
	const ball: P = [free[0], tossing ? -232 - 920 * tossT * (1 - tossT) : free[1] - 17];
	const face = faceAt(pose, p, ball[1]);

	// Motion smear behind fast paddles.
	const trail = Array.from({ length: 7 }, (_, k) => rigAt(pose, p - k * 0.015));
	const speed = Math.hypot(trail[0].px - trail[2].px, trail[0].py - trail[2].py);
	const smear = Math.min(1, Math.max(0, (speed - 25) / 60)) * 0.5;
	const flutter = Math.sin(p * TAU * 5) * 5;

	return (
		<g>
			<defs>
				<radialGradient id={`${id}sh`}>
					<stop offset="0" stopColor="#000" stopOpacity={0.38} />
					<stop offset="1" stopColor="#000" stopOpacity={0} />
				</radialGradient>
				<radialGradient id={`${id}hd`} cx=".38" cy=".3" r=".78">
					<stop offset="0" stopColor="#ffffff" />
					<stop offset=".55" stopColor="#f3f5f9" />
					<stop offset="1" stopColor="#c9d0dc" />
				</radialGradient>
				<linearGradient id={`${id}sr`} x1="0" x2="1" y1="0" y2=".3">
					<stop offset="0" stopColor={c.shirt[0]} />
					<stop offset=".45" stopColor={c.shirt[1]} />
					<stop offset="1" stopColor={c.shirt[2]} />
				</linearGradient>
				<linearGradient id={`${id}pd`} x1="0" x2="1" y1="0" y2="1">
					<stop offset="0" stopColor={c.paddle[0]} />
					<stop offset=".5" stopColor={c.paddle[1]} />
					<stop offset="1" stopColor={c.paddle[2]} />
				</linearGradient>
				<clipPath id={`${id}hc`}>
					<circle r={50.5} />
				</clipPath>
				<clipPath id={`${id}pc`}>
					<path d={PADDLE_FACE} />
				</clipPath>
			</defs>

			{pose !== 'jump' && <ellipse cx={(r.lfx + r.rfx) / 2} cy={2} rx={(r.rfx - r.lfx) / 2 + 60} ry={14} fill={`url(#${id}sh)`} />}

			<g transform={r.tilt ? `rotate(${r.tilt} ${r.rfx} 0)` : undefined}>
				<polyline points={pts(hipL, kL, fL)} {...LIMB} />
				<polyline points={pts(hipR, kR, fR)} {...LIMB} />
				<Shoe at={fL} angle={r.lfa} side={-1} />
				<Shoe at={fR} angle={r.rfa} side={1} />

				<g transform={`translate(${piv[0]} ${piv[1]}) rotate(${r.lean})`} strokeLinejoin="round">
					<path d="M -40 -24 L 40 -24 L 45 24 L 6 26 L 0 8 L -6 26 L -45 24 Z" fill="#3a3f4d" stroke={INK} strokeWidth={5} />
					<path d="M 0 8 L 0 -8 M 30 0 L 40 22" stroke="#272b35" strokeWidth={3} strokeLinecap="round" />
					<line x1={0} y1={-148} x2={0} y2={-126} {...LIMB} />
					<path d={TORSO} fill={`url(#${id}sr)`} />
					<path d="M 28 -128 C 34 -106 30 -96 32 -86 L 30 -16 L 38 -18 L 42 -86 C 40 -98 45 -106 48 -124 Z" fill={c.shirt[2]} opacity={0.55} />
					<path d="M -22 -127 Q 0 -110 22 -127" stroke={c.shirt[2]} strokeWidth={4} fill="none" />
					<path d={TORSO} fill="none" stroke={INK} strokeWidth={5} />
					<ellipse cy={-127} rx={26} ry={6} fill="#000" opacity={0.2} />

					<g transform={`translate(0 -197) rotate(${r.head} 0 53)`}>
						<g fill={c.band} stroke={INK} strokeWidth={3} strokeLinejoin="round">
							<path d={`M -46 -37 L -82 ${-53 + flutter} L -76 ${-37 + flutter} Z`} />
							<path d={`M -46 -31 L -78 ${-17 - flutter} L -68 ${-11 - flutter} Z`} />
						</g>
						<circle r={53} fill={`url(#${id}hd)`} />
						<g clipPath={`url(#${id}hc)`}>
							<path d="M -60 -48 Q 0 -30 60 -48 L 60 -30 Q 0 -12 -60 -30 Z" fill={c.band} stroke={c.bandDark} strokeWidth={3} />
							<path d="M -60 -39 Q 0 -21 60 -39" stroke={c.stripe} strokeWidth={4} fill="none" />
						</g>
						<circle r={6} cx={-49} cy={-34} fill={c.band} stroke={INK} strokeWidth={3} />
						<circle r={53} fill="none" stroke={INK} strokeWidth={6} />
						{face.blush > 0 && (
							<g fill="#ff8fa3" opacity={0.55 * face.blush}>
								<ellipse cx={-31 + face.lx * 0.5} cy={17} rx={9} ry={5} />
								<ellipse cx={31 + face.lx * 0.5} cy={17} rx={9} ry={5} />
							</g>
						)}
						<g transform={`translate(${face.lx * 0.4} ${4 + face.ly * 0.3})`}>
							<path d={`${BROWS[face.brows](-1)} ${BROWS[face.brows](1)}`} stroke={INK} strokeWidth={4.5} fill="none" strokeLinecap="round" />
						</g>
						<Eye kind={face.eyes === 'wink' ? 'open' : face.eyes} x={-17 + face.lx} y={2 + face.ly} />
						<Eye kind={face.eyes === 'wink' ? 'happy' : face.eyes} x={17 + face.lx} y={2 + face.ly} />
						<g transform={`translate(${face.lx * 0.6} ${27 + face.ly * 0.3})`}>
							<MouthShape kind={face.mouth} open={face.open} />
						</g>
						{face.anger > 0 && (
							<g transform={`translate(54 -50) scale(${face.anger * (1 + 0.15 * Math.sin(p * TAU * 4))})`} fill="none" strokeLinecap="round">
								<path d="M -10 -3 Q -3 -3 -3 -10 M 3 -10 Q 3 -3 10 -3 M 10 3 Q 3 3 3 10 M -3 10 Q -3 3 -10 3" stroke={INK} strokeWidth={7} />
								<path d="M -10 -3 Q -3 -3 -3 -10 M 3 -10 Q 3 -3 10 -3 M 10 3 Q 3 3 3 10 M -3 10 Q -3 3 -10 3" stroke="#ff5a3c" strokeWidth={3.5} />
							</g>
						)}
						{face.sweat > 0 && (
							<path transform={`translate(-58 ${-14 + 18 * ((p * 3) % 1)})`} opacity={face.sweat} d="M 0 -12 Q 7 0 0 6 Q -7 0 0 -12 Z" fill="#9adcff" stroke={INK} strokeWidth={2.5} />
						)}
					</g>
				</g>

				<polyline points={pts(sL, eL, free)} {...LIMB} />
				<polyline points={pts(sR, eR, grip)} {...LIMB} />

				{smear > 0.01 &&
					trail.slice(0, -1).map((t, k) => (
						<line key={k} x1={t.px} y1={t.py} x2={trail[k + 1].px} y2={trail[k + 1].py} stroke="#fff" strokeWidth={(6 - k) * 9} strokeLinecap="round" opacity={smear * (1 - k / 6)} />
					))}

				<g transform={`translate(${grip[0]} ${grip[1]}) rotate(${r.pa})`} strokeLinejoin="round">
					<rect x={-7} y={-30} width={14} height={44} rx={5} fill="#22252e" stroke={INK} strokeWidth={3} />
					<path d="M -7 -16 L 7 -10 M -7 -4 L 7 2" stroke="#4a5060" strokeWidth={2} />
					<path d="M -8 -24 L 8 -24 L 15 -32 L -15 -32 Z" fill="#22252e" stroke={INK} strokeWidth={3} />
					<path d={PADDLE_FACE} fill={`url(#${id}pd)`} />
					<g clipPath={`url(#${id}pc)`}>
						<rect x={-40} y={-64} width={80} height={7} fill={c.paddleStripe} />
						<rect x={-40} y={-78} width={80} height={7} fill={c.paddleStripe} />
						<path d="M -38 -42 L -22 -42 L -10 -132 L -26 -132 Z" fill="#fff" opacity={0.16} />
					</g>
					<path d={PADDLE_FACE} fill="none" stroke={INK} strokeWidth={6} />
				</g>

				<circle cx={grip[0]} cy={grip[1]} r={14} fill={`url(#${id}hd)`} stroke={INK} strokeWidth={4.5} />
				<circle cx={free[0]} cy={free[1]} r={14} fill={`url(#${id}hd)`} stroke={INK} strokeWidth={4.5} />
				{pose === 'follow' && (
					<g transform={`translate(${ball[0]} ${ball[1]}) scale(13)`}>
						<PaddleBall spin={p * 720} />
					</g>
				)}
			</g>
		</g>
	);
}

// Hole layout on a unit sphere seen head-on: [x, y, radial radius, tangential radius, angle].
const HOLES = [[0, 0], ...[0, 1, 2, 3, 4, 5].map((k) => [0.5, k * 60]), ...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => [0.82, 22.5 + k * 45])].map(([rho, deg = 0]) => {
	const a = (deg * Math.PI) / 180;
	return [rho * Math.cos(a), rho * Math.sin(a), 0.12 * Math.sqrt(1 - rho * rho), 0.12, deg] as const;
});

// Pickleball centred at (0,0), radius 1. `spin` (deg) rotates the holes only so the shading stays lit from top-left.
export function PaddleBall({ spin = 0 }: { spin?: number } = {}) {
	const id = useId().replace(/[^\w-]/g, '');
	return (
		<g>
			<defs>
				<radialGradient id={`${id}b`} cx=".36" cy=".3" r=".8">
					<stop offset="0" stopColor="#f8ffa8" />
					<stop offset=".55" stopColor="#d4ee1f" />
					<stop offset="1" stopColor="#87a40a" />
				</radialGradient>
			</defs>
			<circle r={1} fill={`url(#${id}b)`} />
			<g transform={`rotate(${spin})`} fill="#4b6a08" opacity={0.85}>
				{HOLES.map(([x, y, rx, ry, deg], i) => (
					<ellipse key={i} cx={x} cy={y} rx={rx} ry={ry} transform={`rotate(${deg} ${x} ${y})`} />
				))}
			</g>
			<ellipse cx={-0.38} cy={-0.42} rx={0.26} ry={0.14} transform="rotate(-35 -0.38 -0.42)" fill="#fff" opacity={0.5} />
			<circle r={1} fill="none" stroke={INK} strokeWidth={0.2} />
		</g>
	);
}
