import { z } from 'zod';
import { CAMERAS, FACES, PATHS, TONES } from '../remotion/golf/visual.ts';

const Visual = z.object({
  camera: z.enum(CAMERAS),
  swing: z.boolean(),
  face: z.enum(FACES).optional(),
  path: z.enum(PATHS).optional(),
  label: z.object({ text: z.string().trim().min(1).max(28), tone: z.enum(TONES) }).optional(),
}).strict();

export const Script = z.object({
  title: z.string().trim().min(1).max(100),
  hook: z.string().trim().min(1).max(60),
  caption: z.string().trim().min(1).max(2000),
  beats: z.array(z.object({ narration: z.string().trim().min(1), visual: Visual }).strict()).min(1),
}).superRefine((script, ctx) => {
  const narration = script.beats.map(beat => beat.narration).join(' ');
  const words = narration.split(/\s+/).length;
  if (words < 75 || words > 150) ctx.addIssue({ code: 'custom', message: `Narration is ${words} words; keep it 75 to 150` });
  // Spelled-out numbers keep the spoken words, captions and script text identical.
  if (/\d/.test(narration)) ctx.addIssue({ code: 'custom', message: 'Write numbers as words in narration' });
});

export type Script = z.infer<typeof Script>;
