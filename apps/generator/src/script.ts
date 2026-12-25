import { z } from 'zod';
import { CAMERAS, FACES, PATHS, TONES } from '../remotion/golf/visual.ts';

const label = z.object({ text: z.string().trim().min(1).max(28), tone: z.enum(TONES) }).optional();
const Golf = z.object({
  camera: z.enum(CAMERAS),
  swing: z.boolean(),
  face: z.enum(FACES).optional(),
  path: z.enum(PATHS).optional(),
  label,
}).strict();
const Bouldering = z.object({
  camera: z.enum(['spill', 'open_rim', 'cord_lock', 'gap', 'chalk_ball', 'packed']),
  label,
}).strict();

// Each Glow Theory episode is one camera; step selects the illustration.
const eightStepEpisodes = ['driver-window', 'menopause-collagen', 'delayed-shedding'] as const;
export const EPISODES = [
  'missed-ears', 'pool-spf', 'face-wash', 'brush-day', 'lip-balm', 'hot-shower', 'retinol-pace', 'patch-test', 'hairline', 'gym-skin',
  'patch-myth', 'nose-dots', 'nail-eyes', 'lime-sun', 'hidden-scent', 'tinted-spf', 'back-wash', 'arm-bumps', 'bedtime-sweat', 'spot-treatment',
  'moisturizer-timing', 'scalp-shampoo', 'towel-friction', 'antiperspirant-timing',
  ...eightStepEpisodes,
] as const;
export type Episode = typeof EPISODES[number];
const episodes: readonly string[] = EPISODES;
export const PICK_CARDS = ['shampoo-picks', 'towel-picks', 'sweat-picks'] as const;
const Beauty = z.object({
  camera: z.enum(['vanity', 'clock', 'reapply', 'dive', 'city', 'cells', 'lipids', 'escape', 'serum', 'attract', 'pair', 'repair', 'seal', 'damp', 'hold', 'follow', 'moisturizer-picks', ...PICK_CARDS, ...EPISODES]),
  heading: z.string().trim().min(1).max(24),
  // The pilot's shots predate steps.
  step: z.number().int().min(1).max(8).optional(),
}).strict().superRefine((visual, ctx) => {
  const max = eightStepEpisodes.some(camera => camera === visual.camera) ? 8 : 6;
  if (visual.step === undefined ? episodes.includes(visual.camera) : visual.step > max) {
    ctx.addIssue({ code: 'custom', path: ['step'], message: `${visual.camera} needs a step from 1 to ${max}` });
  }
});

const Court = z.object({
  camera: z.enum(['court']),
  shot: z.enum([
    'toe', 'momentum', 'volley', 'reset', 'dink', 'bounce', 'serve', 'short', 'foot', 'drop', 'return', 'rush',
    'tape', 'net', 'post', 'line', 'out', 'long', 'body', 'hand', 'miss', 'double', 'spin', 'reach', 'winner',
    'protest', 'smug', 'ready', 'follow',
  ]),
  heading: z.string().trim().min(1).max(20),
}).strict();
export type CourtShot = z.infer<typeof Court>['shot'];

const beat = z.object({
  // Handwritten scripts and saved drafts may predate shot hints.
  shotHint: z.string().trim().min(1).max(160).optional(),
  narration: z.string().trim().min(1),
}).strict();
const beats = <V extends z.ZodType>(visual: V) => z.array(beat.extend({ visual })).min(1);
const base = z.object({
  title: z.string().trim().min(1).max(100),
  hook: z.string().trim().min(1).max(60),
  caption: z.string().trim().min(1).max(2000),
});

const spoken = (script: { niche: string; beats: { narration: string }[] }, ctx: z.core.$RefinementCtx) => {
  const narration = script.beats.map(beat => beat.narration).join(' ');
  const words = narration.split(/\s+/).length;
  const min = script.niche === 'pickleball' ? 50 : 75; // Paddle IQ is testing twenty-second videos.
  if (words < min || words > 150) ctx.addIssue({ code: 'custom', message: `Narration is ${words} words; keep it ${min} to 150` });
  // Short punchlines and commands can leave "you" implied.
  const address = /\b(?:you|your|yours|yourself|yourselves)\b/i;
  const direct = script.beats.reduce((count, beat) => count + Number(address.test(beat.narration)), 0);
  if (!address.test(script.beats[0]?.narration ?? '') || direct * 2 < script.beats.length) {
    ctx.addIssue({ code: 'custom', message: 'Keep the viewer in second person. Use you or your in the opening beat and at least half the beats.' });
  }
  if (/\b(?:i|me|my|mine|myself|we|us|our|ours|ourselves)\b/i.test(narration)) {
    ctx.addIssue({ code: 'custom', message: 'Rewrite first-person lines in second person. Describe what you do, not what I or we do.' });
  }
  // Spelled-out numbers keep the spoken words, captions and script text identical.
  if (/\d/.test(narration)) ctx.addIssue({ code: 'custom', message: 'Write numbers as words in narration' });
};

export const Script = z.discriminatedUnion('niche', [
  base.extend({ niche: z.literal('beauty'), beats: beats(Beauty) }),
  base.extend({ niche: z.literal('pickleball'), beats: beats(Court) }),
  base.extend({ niche: z.literal('bouldering'), beats: beats(Bouldering) }),
  base.extend({ niche: z.literal('golf'), beats: beats(Golf) }),
]).superRefine(spoken);

export type Script = z.infer<typeof Script>;

// Put beats[0].shotHint first in the writer's structured output, before any copy.
export const Narration = z.object({
  beats: z.array(beat).min(1),
  ...base.shape,
  niche: z.enum(['bouldering', 'golf', 'beauty']),
}).superRefine(spoken);

export type Narration = z.infer<typeof Narration>;
