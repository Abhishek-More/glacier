import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { complete, type Meter } from '@glacier/claude';

const run = promisify(execFile);
const BODY_SAMPLES = 4;
const PROMPT = `You are the final quality gate for a vertical 1080x1920 short-form video. You receive the exact first frame followed by samples in order across the video, downscaled to 540x960.
Judge image 1 on its own, ignoring all text, audio and later frames. Fail if it is only setup (such as a title, logo, product grid, fade-in or idle subject) or no action, problem or contrast is visible yet. A viewer should see what is unusual at a glance, not need to understand the cause or fix. Do not predict popularity.
Fail if any frame is blank or a solid color, shows broken rendering (glitches, corruption, missing or garbled geometry, black holes, stretched or torn textures), has the main subject or visuals clipped or cut off by the frame edges, or has text overlays that are unreadable (cut off, overlapping, garbled, misspelled, or too low contrast to read).
Ignore stylistic choices and minor imperfections a typical viewer would not notice.
The reason names the failing frame and problem, or briefly confirms why it passes.`;

type Probe = {
  format: { format_name: string };
  streams: { codec_type: string; codec_name: string; width?: number; height?: number; pix_fmt?: string; r_frame_rate: string; duration?: string }[];
};

export async function checkVideo(file: string, duration: number, meter?: Meter, vision = complete): Promise<void> {
  const probe = await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_entries',
    'format=format_name:stream=codec_type,codec_name,width,height,pix_fmt,r_frame_rate,duration', file]);
  const { format, streams } = JSON.parse(probe.stdout) as Probe;
  const video = streams.find((s) => s.codec_type === 'video');
  if (!format.format_name.split(',').includes('mp4')) throw new Error(`Expected MP4, got ${format.format_name}`);
  if (video?.codec_name !== 'h264' || video.width !== 1080 || video.height !== 1920 || video.pix_fmt !== 'yuv420p') {
    throw new Error(`Expected 1080x1920 yuv420p H264 video, got ${video ? `${video.width}x${video.height} ${video.pix_fmt} ${video.codec_name}` : 'none'}`);
  }
  const audio = streams.find((s) => s.codec_type === 'audio');
  if (!audio) throw new Error('Missing audio stream');

  // Remotion renders ceil(duration * fps) frames, so allow a couple of frames of rounding.
  const [num, den] = video.r_frame_rate.split('/').map(Number);
  const frame = den / num;
  if (!(Number.isFinite(frame) && frame > 0)) throw new Error(`Invalid frame rate ${video.r_frame_rate}`);
  const measured = Number(video.duration);
  if (!Number.isFinite(measured)) throw new Error(`Invalid video stream duration ${video.duration}`);
  // Narration may end up to the 0.5s outro before the video; anything shorter is truncated audio.
  const audioLength = Number(audio.duration);
  if (!Number.isFinite(audioLength)) throw new Error(`Invalid audio stream duration ${audio.duration}`);
  if (!(Math.abs(audioLength - duration) <= 1)) throw new Error(`Audio is ${audioLength}s, expected ${duration}s`);
  if (!(measured >= 30 - frame && measured <= 60 + frame)) throw new Error(`Video is ${measured}s, expected 30-60s`);
  if (!(Math.abs(measured - duration) <= 2 * frame)) throw new Error(`Video is ${measured}s, expected ${duration}s`);

  // One full decode pass: corruption, sustained black (>=1s), sustained silence (>=1.5s) and loudness.
  const { stderr } = await run('ffmpeg', ['-nostdin', '-hide_banner', '-nostats', '-loglevel', 'level+info', '-xerror', '-i', file,
    '-vf', 'blackdetect=d=1:pix_th=0.1', '-af', 'silencedetect=n=-50dB:d=1.5,volumedetect', '-f', 'null', '-'], { maxBuffer: 16 << 20 });
  const decodeError = stderr.match(/\[(?:error|fatal|panic)\].*/);
  if (decodeError) throw new Error(`Decode error: ${decodeError[0]}`);
  if (stderr.includes('black_start:')) throw new Error('Sustained black video');
  if (stderr.includes('silence_start:')) throw new Error('Sustained silence');
  const peak = Number([...stderr.matchAll(/max_volume: (\S+) dB/g)].at(-1)?.[1]);
  if (!(peak >= -20)) throw new Error(`Audio is not audible (peak ${peak} dB)`);

  const times = [0, ...Array.from({ length: BODY_SAMPLES }, (_, i) => measured * (i + 0.5) / BODY_SAMPLES)];
  const frames = await Promise.all(times.map(async (time, i) => {
    const { stdout } = await run('ffmpeg', ['-nostdin', '-v', 'error', '-ss', String(time), '-i', file,
      '-frames:v', '1', '-vf', 'scale=540:960', '-c:v', 'mjpeg', '-q:v', '4', '-f', 'image2pipe', 'pipe:1'], { encoding: 'buffer', maxBuffer: 16 << 20 });
    if (!stdout.length) throw new Error(`Could not extract frame ${i + 1}`);
    return { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: stdout.toString('base64') } } as const;
  }));

  const verdict = await vision(PROMPT, [...frames, { type: 'text', text: `${frames.length} frames from a ${measured.toFixed(1)}s video.` }], {
    type: 'object', additionalProperties: false, required: ['pass', 'reason'],
    properties: { pass: { type: 'boolean' }, reason: { type: 'string' } },
  }, meter) as { pass?: unknown; reason?: unknown } | null | undefined;
  // Fails closed: anything but a boolean pass with a non-empty reason is rejected.
  if (typeof verdict?.pass !== 'boolean' || typeof verdict.reason !== 'string' || !verdict.reason.trim()) {
    throw new Error('Vision check returned invalid verdict');
  }
  if (!verdict.pass) throw new Error(`Vision check rejected: ${verdict.reason}`);
}
