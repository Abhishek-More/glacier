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

// Each Glow Theory episode is one camera; its six beats pick a scene with step.
export const EPISODES = [
  'missed-ears', 'pool-spf', 'face-wash', 'brush-day', 'lip-balm', 'hot-shower', 'retinol-pace', 'patch-test', 'hairline', 'gym-skin',
  'patch-myth', 'nose-dots', 'nail-eyes', 'lime-sun', 'hidden-scent', 'tinted-spf', 'back-wash', 'arm-bumps', 'bedtime-sweat', 'spot-treatment',
  'moisturizer-timing',
] as const;
export type Episode = typeof EPISODES[number];
const episodes: readonly string[] = EPISODES;
const Beauty = z.object({
  camera: z.enum(['vanity', 'clock', 'reapply', 'dive', 'city', 'cells', 'lipids', 'escape', 'serum', 'attract', 'pair', 'repair', 'seal', 'damp', 'hold', 'follow', 'moisturizer-picks', ...EPISODES]),
  heading: z.string().trim().min(1).max(24),
  // The pilot's shots predate steps.
  step: z.number().int().min(1).max(6).optional(),
}).strict().superRefine((visual, ctx) => {
  if (episodes.includes(visual.camera) && visual.step === undefined) {
    ctx.addIssue({ code: 'custom', path: ['step'], message: `${visual.camera} needs a step from 1 to 6` });
  }
});

const beat = z.object({
  narration: z.string().trim().min(1),
  // Handwritten scripts and saved drafts may predate shot hints.
  shotHint: z.string().trim().min(1).max(160).optional(),
}).strict();
const beats = <V extends z.ZodType>(visual: V) => z.array(beat.extend({ visual })).min(1);
const base = z.object({
  title: z.string().trim().min(1).max(100),
  hook: z.string().trim().min(1).max(60),
  caption: z.string().trim().min(1).max(2000),
});

const spoken = (script: { beats: { narration: string }[] }, ctx: z.core.$RefinementCtx) => {
  const narration = script.beats.map(beat => beat.narration).join(' ');
  const words = narration.split(/\s+/).length;
  if (words < 75 || words > 150) ctx.addIssue({ code: 'custom', message: `Narration is ${words} words; keep it 75 to 150` });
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
  base.extend({ niche: z.literal('bouldering'), beats: beats(Bouldering) }),
  base.extend({ niche: z.literal('golf'), beats: beats(Golf) }),
]).superRefine(spoken);

export type Script = z.infer<typeof Script>;

// The writer suggests what to show; only the director supplies executable visuals.
export const Narration = base.extend({
  niche: z.enum(['bouldering', 'golf', 'beauty']),
  beats: z.array(beat).min(1),
}).superRefine(spoken);

export type Narration = z.infer<typeof Narration>;
