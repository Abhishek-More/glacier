import { execFileSync } from 'node:child_process';
import { copyFile, cp, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { narrate } from '@glacier/voiceover';
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';
import type postgres from 'postgres';
import type { Word } from '../remotion/Short.tsx';
import { PICK_CARDS, type Script } from './script.ts';
import { meter } from './usage.ts';

const root = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
// GPU-less Linux containers (Railway): SwiftShader via ANGLE and at most two tabs, since each holds a 1080x1920 page.
const linux = process.platform === 'linux';

type Narration = { duration: number; words: Word[] };

// narrate() renames words.json last, so a words.json matching this narration marks a finished voice.wav.
async function savedNarration(dir: string, text: string): Promise<Narration | undefined> {
  try {
    const saved: Narration = JSON.parse(await readFile(join(dir, 'words.json'), 'utf8'));
    const { size } = await stat(join(dir, 'voice.wav'));
    if (size > 44 && saved.duration > 0 && saved.words.map(word => word.text).join(' ') === text) return saved;
  } catch {
    // Missing or unreadable pair: narrate again.
  }
}

/** Renders a 'generating' video row from its saved script. Leaves status alone; the caller sets the terminal status. */
export async function renderVideo(sql: postgres.Sql, id: string, tipSlug: string, script: Script, voice: string) {
  const stageEntry = (name: string) => sql`jsonb_build_array(jsonb_build_object('name', ${name}::text, 'at', now()))`;
  // Every write is guarded by status = 'generating', so nothing lands after the row finishes.
  const stage = (name: string) => sql`
    update videos set stage = ${name}, stages = stages || ${stageEntry(name)}, updated_at = now()
    where id = ${id} and status = 'generating' and stage is distinct from ${name}`;
  // At most one progress write in flight; the render never waits on it.
  let progressWrite: Promise<unknown> | undefined;
  let lastProgress = -1;
  let lastProgressAt = 0;
  const dir = root(`out/${id}`);
  const usage = meter(sql, { video_id: id });
  let renderStarted: number | undefined;
  const work = await mkdtemp(join(tmpdir(), 'glacier-render-'));
  try {
    await stage('Voiceover');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'script.json'), JSON.stringify(script, null, 2));
    const text = script.beats.map(beat => beat.narration).join(' ').trim().replace(/\s+/g, ' ');
    const saved = await savedNarration(dir, text);
    if (saved) console.log('voice: reusing', join(dir, 'voice.wav'));
    const { duration, words } = saved ?? await narrate(text, dir, voice, usage);

    // Beat times come from the measured narration, never from the script.
    const beatWordCounts = script.beats.map(beat => beat.narration.split(/\s+/).length);
    await stage('Word timings');
    // Paddle IQ uses the faster Brian take. Keep the cached WAV and its timings at original speed.
    const speed = script.niche === 'pickleball' ? 1.15 : 1;
    if (speed !== 1) {
      for (const word of words) {
        word.start /= speed;
        word.end /= speed;
      }
    }
    let end = duration / speed + 0.5;
    const pauses: number[] = [];
    let firstWord = 0;
    let cut = 0;
    const beats = script.beats.map((beat, i) => {
      const start = cut;
      firstWord += beatWordCounts[i];
      const next = script.beats[i + 1];
      cut = next ? words[firstWord].start : end;
      // Finish the pop and staggered reveal before Brian starts describing the picks.
      if (next?.visual.camera === 'moisturizer-picks') cut -= Math.min(.85, (cut-start)/2);
      if (PICK_CARDS.some(camera => camera === next?.visual.camera)) {
        // Split in the gap, not through the first consonant of the comment prompt.
        cut = (words[firstWord - 1].end + cut) / 2;
        pauses.push(cut - pauses.length * 2);
        for (let j = firstWord; j < words.length; j++) {
          words[j].start += 2;
          words[j].end += 2;
        }
        end += 2;
      }
      return { start, end: cut, visual: beat.visual };
    });

    console.log('render: Remotion');
    // Automation appends mapped links. Manual renders only know links already in the caption.
    const [{ affiliate }] = await sql<{ affiliate: boolean }[]>`
      select exists (
        select 1 from videos v join tip_products tp on tp.tip_id = v.tip_id
        join products p on p.id = tp.product_id
        where v.id = ${id} and btrim(p.affiliate_url) <> ''
          and (v.pipeline_niche_id is not null or strpos(${script.caption}, btrim(p.affiliate_url)) > 0)
      ) as affiliate`;
    const inputProps = { hook: script.hook, duration: end, words, beats, narrated: true, affiliate };
    await stage('Bundling');
    renderStarted = performance.now();
    // The bundle serves only the narration and the niche's static assets, never earlier outputs in dir.
    const publicDir = join(work, 'public');
    await mkdir(publicDir);
    if (script.niche === 'golf') await cp(root('public/golf'), join(publicDir, 'golf'), { recursive: true });
    if (script.beats.some(beat => beat.visual.camera === 'moisturizer-picks')) {
      await cp(root('public/beauty/moisturizer-picks'), join(publicDir, 'beauty/moisturizer-picks'), { recursive: true });
    }
    for (const camera of PICK_CARDS) {
      if (!script.beats.some(beat => beat.visual.camera === camera)) continue;
      const dest = join(publicDir, 'beauty');
      await mkdir(dest, { recursive: true });
      await copyFile(root(`public/beauty/${camera}.webp`), join(dest, `${camera}.webp`));
      await copyFile(root('public/beauty/moisturizer-picks/pop.wav'), join(dest, 'pop.wav'));
    }
    const voiceFile = join(dir, 'voice.wav');
    const audio = join(publicDir, 'voice.wav');
    if (speed !== 1) {
      execFileSync('ffmpeg', ['-v', 'error', '-i', voiceFile, '-af', `atempo=${speed}`, audio]);
    } else if (!pauses.length) {
      await copyFile(voiceFile, audio);
    } else {
      const clips = [0, ...pauses].map((start, i) => {
        const trim = i < pauses.length ? `:end=${pauses[i]},apad=pad_dur=2` : '';
        return `[0:a]atrim=start=${start}${trim},asetpts=PTS-STARTPTS[a${i}]`;
      });
      const inputs = clips.map((_, i) => `[a${i}]`).join('');
      execFileSync('ffmpeg', ['-v', 'error', '-i', voiceFile, '-filter_complex',
        `${clips.join(';')};${inputs}concat=n=${clips.length}:v=0:a=1`, audio]);
    }
    const serveUrl = await bundle({ entryPoint: root('remotion/index.ts'), publicDir, outDir: join(work, 'bundle') });
    const composition = await selectComposition({ serveUrl, id: 'Short', inputProps });
    const video = join(dir, 'video.mp4');
    const partial = join(dir, 'video.partial.mp4');
    await rm(video, { force: true });
    await stage('Rendering');
    await renderMedia({
      composition, serveUrl, inputProps, codec: 'h264', outputLocation: partial,
      chromiumOptions: { gl: linux ? 'swangle' : 'angle' }, concurrency: linux ? Math.min(2, availableParallelism()) : null,
      onProgress: ({ progress }) => {
        const percent = Math.floor(progress * 100);
        if (progressWrite || percent === lastProgress || Date.now() - lastProgressAt < 1000) return;
        lastProgress = percent;
        lastProgressAt = Date.now();
        progressWrite = sql`update videos set progress = ${percent}, updated_at = now() where id = ${id} and status = 'generating' and stage = 'Rendering'`
          .catch(error => console.warn('progress write failed:', String(error)))
          .finally(() => { progressWrite = undefined; });
      },
    });
    await progressWrite;
    await rename(partial, video);

    await writeFile(join(dir, 'meta.json'), JSON.stringify({ videoId: id, tip: tipSlug, title: script.title, caption: script.caption, video }, null, 2));
    const { count } = await sql`
      update videos set stage = 'Rendered', stages = stages || ${stageEntry('Rendered')}, progress = 100,
        duration_seconds = ${end}, rendered_at = now(), artifact_dir = ${dir}, updated_at = now()
      where id = ${id} and status = 'generating'`;
    if (!count) throw new Error(`Video ${id} is no longer generating`);
    return { file: video, duration: end };
  } finally {
    // Bundling through the end of this call; a failed bundle or render still spent its wall time.
    if (renderStarted !== undefined) usage({ provider: 'render', seconds: (performance.now() - renderStarted) / 1000 });
    await progressWrite;
    await rm(work, { recursive: true, force: true });
  }
}
