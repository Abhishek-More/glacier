import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';

const Word = z.object({ text: z.string().min(1), start: z.number().nonnegative(), end: z.number().nonnegative() });
const Speech = z.object({
  audio_base64: z.base64().min(1),
  alignment: z.object({
    characters: z.array(z.string().min(1)),
    character_start_times_seconds: z.array(z.number().nonnegative()),
    character_end_times_seconds: z.array(z.number().nonnegative()),
  }),
});

/** ElevenLabs reports its billed credits; Kokoro runs locally, so only its wall time is known. */
export type Meter = (usage: { provider: 'elevenlabs' | 'kokoro'; model: string | null; credits?: number | null; seconds?: number }) => void;

async function elevenLabs(text: string, pcm: string, meter?: Meter) {
  const key = process.env.ELEVENLABS_API_KEY?.trim();
  if (!key) throw new Error('Set ELEVENLABS_API_KEY in the repo-root .env');
  const voice = process.env.ELEVENLABS_VOICE_ID || 'JBFqnCBsd6RMkjVDRZzb'; // George
  const model = process.env.ELEVENLABS_MODEL_ID || 'eleven_v4';
  console.log('voice: ElevenLabs', model, voice);
  const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}/with-timestamps?output_format=pcm_24000`, {
    method: 'POST',
    headers: { 'xi-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({ text, model_id: model }),
    signal: AbortSignal.timeout(240_000),
    redirect: 'error',
  });
  const cost = response.headers.get('character-cost');
  meter?.({ provider: 'elevenlabs', model, credits: cost && Number.isFinite(+cost) ? +cost : null });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(`ElevenLabs ${response.status}: ${error?.detail?.message ?? response.statusText}`);
  }
  const { audio_base64, alignment } = Speech.parse(await response.json());
  const { characters, character_start_times_seconds: starts, character_end_times_seconds: ends } = alignment;
  if (characters.length !== starts.length || characters.length !== ends.length) {
    throw new Error('Incomplete ElevenLabs character timings');
  }
  // Use the original alignment, not normalized text: captions and beats follow script words.
  const words = [];
  let first = 0;
  for (let i = 0; i <= characters.length; i++) {
    if (i < characters.length && !/^\s+$/.test(characters[i])) continue;
    if (i > first) words.push({ text: characters.slice(first, i).join(''), start: starts[first], end: ends[i - 1] });
    first = i + 1;
  }
  await writeFile(pcm, Buffer.from(audio_base64, 'base64'));
  return words;
}

function kokoro(text: string, pcm: string, voice: string, meter?: Meter) {
  console.log('voice: Kokoro', voice);
  const project = join(import.meta.dirname, 'kokoro');
  const started = performance.now();
  let result: string;
  try {
    result = execFileSync('uv', ['run', '--quiet', '--project', project, 'python', join(project, 'tts.py'), pcm, voice], {
      env: { ...process.env, PYTORCH_ENABLE_MPS_FALLBACK: '1' },
      input: text, encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'],
    });
  } finally {
    meter?.({ provider: 'kokoro', model: null, seconds: (performance.now() - started) / 1000 });
  }
  return Word.array().parse(JSON.parse(result));
}

/** One narration per directory. Both providers produce mono 24 kHz signed 16-bit PCM. */
export async function narrate(text: string, dir: string, localVoice = 'am_fenrir', meter?: Meter) {
  text = text.trim().replace(/\s+/g, ' ');
  if (!text) throw new Error('Narration is empty');
  const provider = process.env.VOICE_PROVIDER ?? 'local';
  if (provider !== 'local' && provider !== 'elevenlabs') throw new Error('VOICE_PROVIDER must be local or elevenlabs');
  await mkdir(dir, { recursive: true });
  const work = await mkdtemp(join(dir, '.voice-'));
  try {
    const pcm = join(work, 'voice.pcm');
    const words = provider === 'local' ? kokoro(text, pcm, localVoice, meter) : await elevenLabs(text, pcm, meter);
    const { size } = await stat(pcm);
    if (!size || size % 2) throw new Error('Invalid voiceover PCM');
    const duration = size / (24000 * 2);
    if (words.map(word => word.text).join(' ') !== text) throw new Error('Voiceover alignment does not match the script');
    for (const [i, word] of words.entries()) {
      // ElevenLabs can time the final punctuation through silence trimmed from the PCM.
      if (i === words.length - 1) word.end = Math.min(word.end, duration);
      if (word.start < (words[i - 1]?.start ?? 0) || word.start >= duration || word.end < word.start || word.end > duration) {
        throw new Error(`Invalid voiceover timing at word ${i + 1}: ${word.start}..${word.end}s of ${duration}s`);
      }
    }
    const timings = { duration, words };
    execFileSync('ffmpeg', ['-v', 'error', '-f', 's16le', '-ar', '24000', '-ac', '1', '-i', pcm,
      '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-ar', '24000', join(work, 'voice.wav')]);
    await writeFile(join(work, 'words.json'), JSON.stringify(timings, null, 2));
    for (const file of ['voice.wav', 'words.json']) await rename(join(work, file), join(dir, file));
    return timings;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [path, dir] = process.argv.slice(2);
  if (!path || !dir) throw new Error('Usage: pnpm voiceover <script.json|script.txt> <output-dir>');
  const source = await readFile(path, 'utf8');
  const text = path.endsWith('.json')
    ? z.array(z.object({ narration: z.string().trim().min(1) })).parse(JSON.parse(source).beats).map(b => b.narration).join(' ')
    : source;
  const { duration } = await narrate(text, dir);
  console.log(`${duration.toFixed(2)}s: ${join(dir, 'voice.wav')} and ${join(dir, 'words.json')}`);
}
