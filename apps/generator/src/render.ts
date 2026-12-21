import { copyFile, cp, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { narrate } from '@glacier/voiceover';
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';
import type postgres from 'postgres';
import type { Word } from '../remotion/Short.tsx';
import type { Script } from './script.ts';

const root = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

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
  const work = await mkdtemp(join(tmpdir(), 'glacier-render-'));
  try {
    await stage('Voiceover');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'script.json'), JSON.stringify(script, null, 2));
    const text = script.beats.map(beat => beat.narration).join(' ').trim().replace(/\s+/g, ' ');
    const saved = await savedNarration(dir, text);
    if (saved) console.log('voice: reusing', join(dir, 'voice.wav'));
    const { duration, words } = saved ?? await narrate(text, dir, voice);

    // Beat times come from the measured narration, never from the script.
    const beatWordCounts = script.beats.map(beat => beat.narration.split(/\s+/).length);
    await stage('Word timings');
    const end = duration + 0.5;
    let firstWord = 0;
    let cut = 0;
    const beats = script.beats.map((beat, i) => {
      const start = cut;
      firstWord += beatWordCounts[i];
      const next = script.beats[i + 1];
      cut = next ? words[firstWord].start : end;
      // Finish the pop and staggered reveal before Brian starts describing the picks.
      if (next?.visual.camera === 'moisturizer-picks') cut -= Math.min(.85, (cut-start)/2);
      return { start, end: cut, visual: beat.visual };
    });

    console.log('render: Remotion');
    const inputProps = { hook: script.hook, duration: end, words, beats, narrated: true };
    await stage('Bundling');
    // The bundle serves only the narration and the niche's static assets, never earlier outputs in dir.
    const publicDir = join(work, 'public');
    await mkdir(publicDir);
    if (script.niche === 'golf') await cp(root('public/golf'), join(publicDir, 'golf'), { recursive: true });
    if (script.beats.some(beat => beat.visual.camera === 'moisturizer-picks')) {
      await cp(root('public/beauty/moisturizer-picks'), join(publicDir, 'beauty/moisturizer-picks'), { recursive: true });
    }
    await copyFile(join(dir, 'voice.wav'), join(publicDir, 'voice.wav'));
    const serveUrl = await bundle({ entryPoint: root('remotion/index.ts'), publicDir, outDir: join(work, 'bundle') });
    const composition = await selectComposition({ serveUrl, id: 'Short', inputProps });
    const video = join(dir, 'video.mp4');
    const partial = join(dir, 'video.partial.mp4');
    await rm(video, { force: true });
    await stage('Rendering');
    await renderMedia({
      composition, serveUrl, inputProps, codec: 'h264', outputLocation: partial, chromiumOptions: { gl: 'angle' },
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
    await progressWrite;
    await rm(work, { recursive: true, force: true });
  }
}
