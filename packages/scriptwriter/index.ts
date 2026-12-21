import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { complete, type Meter } from '@glacier/claude';
import { Narration, Script } from '@glacier/generator/script';

export type Tip = {
  niche: string;
  mistake: string;
  fix: string;
  why: string;
  source_url: string;
  visuals: string[];
  products: string[];
};

// New drafts require a hint on every beat, even though older checkpoints can still render.
const Draft = Narration.safeExtend({ beats: z.array(Narration.shape.beats.element.required()).min(1) });
const ATTEMPTS = 3; // first draft plus two corrections of malformed or invalid output
// ponytail: trigram Jaccard against every earlier narration; switch to embeddings if paraphrased repeats slip through.
const NEAR_DUPLICATE = 0.25;
const EXAMPLES: Record<string, string> = { bouldering: 'chalk-bag-spills.json', golf: 'slice-face-to-path.json' };
const SCRIPTS = new URL('../scripts/', import.meta.resolve('@glacier/generator/script'));

// Condensed from .agents/skills/scriptwriter/SKILL.md.
const RULES = `You write Glacier short-form video scripts for one straight-faced narrator. Tell a story the viewer would rather you didn't know about them.
- Before writing any words for the viewer, design the first frame. Write beats[0].shotHint first as one frozen image: the subject and the most surprising visible consequence or contrast already in view. Use only what this tip can demonstrate. No setup, title card, product pitch or sequence of events.
- Cover the text and mute the sound. Can a stranger see what's happening and what's unusual in one second? If not, choose a stronger image. For example, chalk already spilling from a tipped bag, not a bag about to fall. Write the opening line around that image. Explain it later; save the fix and punchline.
- Narrate every script in second person. The viewer makes the mistake, tries the fix and gets the punchline. Say "you" or "your" in the opening beat and at least half the beats. Never switch to "I", "we" or a story about someone else. Commands and short punchlines can leave "you" implied.
- Open on the exact moment things go wrong. Give "you" a small, embarrassing stake besides getting the move right. No intro and no rhetorical hook.
- Let the viewer make a perfectly reasonable excuse or try a fix. Make that choice cause the next problem. Use a short reply, then let the narrator quietly contradict it. Don't announce the joke.
- Show the real fix in the middle. Name the physical cue and why it works in plain language, so the viewer can try it. Preserve the brief's facts and qualifications and add no claims it doesn't support.
- Let the fix work. Then bring back a detail from the opening that makes success awkward. Put the funniest word last and cut. No recap, motivational sign-off or spoken sales pitch.
Swear with uncensored words like fuck and shit where the viewer's composure cracks or a friend gets the last word. Keep the technique cue clear; the joke must still work without the profanity.
Alternate conversational sentences with very short beats. Use commas and periods for pauses. No stage directions and no quotation marks in narration. Cut any joke that could be pasted onto a different tip. Vary the predicament, not just the nouns.
Keep total narration to 75 to 150 words, spell out every number and keep dialogue speakable by one voice.
Each beat pairs a silent shotHint with one shot's worth of spoken words in narration. Keep the hook short and complementary to the picture.
In shotHint, give the director one concrete thing to show as the line lands: an action, contrast or reveal. Use only the available demonstrations, not invented props or characters. Keep it under 160 characters. Suggest what the viewer should notice, not camera IDs, timing, labels or code. Never put directions in the spoken words.
The caption tells the viewer what to try next in one or two sentences. Put no links, sources, product names or hashtags in it: those are appended automatically.`;

const shingles = (text: string) => {
  const words = text.toLowerCase().replaceAll('’', "'").match(/[a-z']+/g) ?? [];
  return new Set(words.slice(2).map((word, i) => `${words[i]} ${words[i + 1]} ${word}`));
};

function similarity(a: Set<string>, b: Set<string>) {
  let shared = 0;
  for (const shingle of a) if (b.has(shingle)) shared++;
  return shared / (a.size + b.size - shared || 1);
}

// Throws on bad tips and provider errors; only malformed or invalid drafts get a correction round.
export async function writeScript(tip: Tip, previous: string[], angle?: string, meter?: Meter): Promise<Narration> {
  const option = Script.options.find(o => o.shape.niche.value === tip.niche);
  if (!option) throw new Error(`Unknown niche "${tip.niche}"`);
  const cameras: readonly string[] = option.shape.beats.element.shape.visual.shape.camera.options;

  // Golf tips list semantic concepts (ball_flight, clubface); other niches list the exact shots the director may use.
  if (tip.niche !== 'golf' && (!tip.visuals.length || tip.visuals.some(visual => !cameras.includes(visual)))) {
    throw new Error(`${tip.niche} tip visuals must be approved cameras (${cameras.join(', ')}); got ${tip.visuals.join(', ') || 'none'}`);
  }

  const rhythm = await readFile(new URL('hip-turn.txt', SCRIPTS), 'utf8');
  const file = EXAMPLES[tip.niche];
  const example = file ? Script.parse(JSON.parse(await readFile(new URL(file, SCRIPTS), 'utf8'))) : null;
  const known = [...previous, rhythm, example?.beats.map(beat => beat.narration).join(' ') ?? ''].map(shingles);

  const credits = [
    tip.products.length ? `Gear example${tip.products.length > 1 ? 's' : ''}: ${tip.products.join(', ')}.` : '',
    `Source: ${tip.source_url}`,
  ].filter(Boolean).join(' ');

  const brief = [
    `Niche: ${tip.niche} (set "niche" to "${tip.niche}")`,
    `Mistake: ${tip.mistake}`,
    `Fix: ${tip.fix}`,
    `Why it works: ${tip.why}`,
    angle && `Creative direction for the story only. Keep the approved facts, technique and second-person voice: ${JSON.stringify(angle)}`,
    tip.visuals.length && `Things the video can demonstrate, so name them plainly: ${tip.visuals.map(visual => visual.replaceAll('_', ' ')).join(', ')}.`,
    tip.niche === 'golf' && 'Golf facts: the ball starts mostly where the clubface points and curves away from the swing path. Assume a right-handed golfer.',
    'Maximum lengths: title 100 characters, hook 60. Keep the caption short.',
    `Spoken rhythm reference. Don't reuse its jokes:\n${rhythm}`,
    example && `Beat timing reference. Don't reuse its jokes:\n${JSON.stringify({
      niche: example.niche,
      title: example.title,
      hook: example.hook,
      beats: example.beats.map(({ narration }) => ({ narration })),
    })}`,
    // ponytail: prompt shows the latest ten; the duplicate check still covers all of them.
    previous.length && `Earlier scripts for this niche. Use a different predicament and different jokes:\n${previous.slice(-10).map(text => `- ${text}`).join('\n')}`,
  ].filter(Boolean).join('\n\n');

  const review = (draft: unknown): Narration | string => {
    if (!draft || typeof draft !== 'object' || Array.isArray(draft)) return 'Reply must be one JSON object.';
    const { caption, niche } = draft as { caption?: unknown; niche?: unknown };
    const problems: string[] = [];
    if (niche !== tip.niche) problems.push(`Set "niche" to exactly "${tip.niche}".`);
    // ponytail: three words is the bar for a real call to action; credits alone must never pass as a caption.
    const meaningful = typeof caption === 'string' && (caption.match(/\p{L}+/gu) ?? []).length >= 3;
    if (!meaningful) problems.push('Write a caption of one or two sentences telling the viewer what to try next.');
    if (typeof caption === 'string' && /https?:|www\.|\.(com|org|net)\b|source:/i.test(caption)) {
      problems.push('Leave links and sources out of the caption; they are appended automatically.');
    }
    const parsed = Draft.safeParse({ ...draft, caption: meaningful ? `${caption.trim()} ${credits}` : caption });
    if (!parsed.success) return [z.prettifyError(parsed.error), ...problems].join('\n');

    const script = parsed.data;
    const narration = script.beats.map(beat => beat.narration).join(' ');
    if (/["“”]/.test(narration)) problems.push('Remove quotation marks from narration.');
    const own = shingles(narration);
    if (known.some(other => similarity(own, other) >= NEAR_DUPLICATE)) {
      problems.push('Narration is too close to an earlier script. Write a new predicament and new jokes.');
    }
    return problems.length ? problems.join('\n') : script;
  };

  // Claude doesn't accept string length constraints. Draft.safeParse still enforces them.
  const schema = Draft.toJSONSchema({
    // Claude Code skips registering StructuredOutput for Zod's default draft 2020-12.
    target: 'draft-7',
    override({ zodSchema, jsonSchema }) {
      delete jsonSchema.minLength;
      delete jsonSchema.maxLength;
      if (zodSchema === Narration.shape.niche) {
        delete jsonSchema.enum;
        jsonSchema.const = tip.niche;
      }
    },
  });
  let request = brief;
  for (let attempt = 1; ; attempt++) {
    const draft = await complete(RULES, request, schema, meter);
    const result = review(draft);
    if (typeof result !== 'string') return result;
    if (attempt === ATTEMPTS) throw new Error(`Script still invalid after ${ATTEMPTS} attempts:\n${result}`);
    request = `${brief}\n\nYour previous draft:\n${JSON.stringify(draft)}\n\nFix these problems and submit the full corrected script:\n${result}`;
  }
}
