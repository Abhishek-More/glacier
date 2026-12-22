import { ThreeCanvas } from '@remotion/three';
import { AbsoluteFill, Html5Audio, Img, Sequence, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { FACE_COLOR, GolfScene, PATH_COLOR } from './golf/Scene';
import type { Tone } from './golf/visual';
import { PICK_CARDS, type Script } from '../src/script';
import { ChalkBagScene } from './ChalkBagScene';
import { GlowTheory } from './GlowTheory';
import { PaddleCourt } from './PaddleCourt';

export const FPS = 30;

export type Word = { text: string; start: number; end: number };
type TimedBeat = { start: number; end: number; visual: Script['beats'][number]['visual'] };
export type ShortProps = { hook: string; duration: number; words: Word[]; beats: TimedBeat[]; narrated: boolean; affiliate: boolean };

const MAX_WORDS_PER_LINE = 3;
const TONE: Record<Tone, { mark: string; color: string }> = {
  bad: { mark: '✗ ', color: '#e5484d' },
  good: { mark: '✓ ', color: '#30a46c' },
  neutral: { mark: '', color: '#1c2024' },
};

// Captions show a few words at a time, breaking early after punctuation.
function toLines(words: Word[]) {
  const lines: Word[][] = [];
  for (const word of words) {
    const line = lines.at(-1);
    if (!line || line.length >= MAX_WORDS_PER_LINE || /[.,!?;:]$/.test(line.at(-1)!.text)) lines.push([word]);
    else line.push(word);
  }
  return lines;
}

const pill = (color: string): React.CSSProperties => ({
  display: 'inline-block', padding: '18px 40px', borderRadius: 999, background: 'rgba(255,255,255,0.94)',
  color, fontSize: 58, fontWeight: 800, boxShadow: '0 8px 30px rgba(0,0,0,0.25)',
});

export const Short = ({ hook, words, beats, narrated, affiliate }: ShortProps) => {
  const { fps, width, height } = useVideoConfig();
  const time = useCurrentFrame() / fps;
  const beatIndex = Math.max(beats.findLastIndex(beat => beat.start <= time), 0);
  const { visual, start, end } = beats[beatIndex];
  const progress = (time - start) / (end - start);
  // Start inside the reveal, past the entrance animation. Keep the cut and word timings intact.
  const pose = beatIndex === 0 ? (2 + progress) / 3 : progress;
  const showVoice = narrated && !('heading' in visual);
  const disclosure = (affiliate || showVoice) && (
    <div style={{ position: 'absolute', top: 96, width: '100%', display: 'flex', justifyContent: 'center', fontFamily: 'Helvetica Neue, Arial, sans-serif' }}>
      <div style={{ padding: '10px 28px', borderRadius: 24, background: 'rgba(0,0,0,0.6)', color: 'white', fontSize: 32, fontWeight: 600, lineHeight: 1.3, textAlign: 'center' }}>
        {affiliate && <div>Ad · I earn from qualifying purchases</div>}
        {showVoice && <div>AI-generated voice · illustration</div>}
      </div>
    </div>
  );
  if (visual.camera === 'court') {
    const lines = toLines(words);
    const line = lines[lines.findLastIndex(candidate => candidate[0].start <= time)] ?? [];
    return (
      <AbsoluteFill>
        {narrated && <Html5Audio src={staticFile('voice.wav')} />}
        <PaddleCourt shot={visual.shot} heading={visual.heading} opening={beatIndex === 0}
          progress={progress} line={line} time={time} />
        {disclosure}
      </AbsoluteFill>
    );
  }
  if ('heading' in visual) {
    return (
      <AbsoluteFill>
        {narrated && <Html5Audio src={staticFile('voice.wav')} />}
        {visual.camera === 'moisturizer-picks' && (
          <Sequence from={Math.ceil(start * fps)} layout="none">
            <Html5Audio src={staticFile('beauty/moisturizer-picks/pop.wav')} />
          </Sequence>
        )}
        <GlowTheory visual={visual} time={time} progress={pose} elapsed={time - start} words={words} />
        {PICK_CARDS.some(camera => camera === visual.camera) && (
          <Sequence from={Math.ceil(start * fps)} durationInFrames={2 * fps}>
            <Img src={staticFile(`beauty/${visual.camera}.webp`)} width={width} height={height} />
            <Html5Audio src={staticFile('beauty/pop.wav')} />
          </Sequence>
        )}
        {disclosure}
      </AbsoluteFill>
    );
  }
  const lines = toLines(words);
  const line = lines[lines.findLastIndex(candidate => candidate[0].start <= time)] ?? [];

  return (
    <AbsoluteFill style={{ fontFamily: 'Helvetica Neue, Arial, sans-serif' }}>
      {narrated && <Html5Audio src={staticFile('voice.wav')} />}
      <ThreeCanvas width={width} height={height} shadows camera={{ fov: 50, near: 0.05, far: 2000 }}>
        {'swing' in visual
          ? <GolfScene visual={visual} beatTime={time - start} opening={beatIndex === 0} />
          : <ChalkBagScene shot={visual.camera} progress={pose} />}
      </ThreeCanvas>
      <div style={{ position: 'absolute', top: 220, width: '100%', padding: '0 70px', boxSizing: 'border-box', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 28 }}>
        {beatIndex === 0 && (
          <div style={{ color: 'white', fontSize: 86, fontWeight: 900, lineHeight: 1.08, textShadow: '0 6px 28px rgba(0,0,0,0.5)' }}>{hook}</div>
        )}
        {visual.label && (
          <div style={pill(TONE[visual.label.tone].color)}>{TONE[visual.label.tone].mark}{visual.label.text}</div>
        )}
        {visual.camera === 'overhead' && (visual.face || visual.path) && (
          <div style={{ display: 'flex', gap: 24 }}>
            {visual.face && <div style={pill(FACE_COLOR)}>Face</div>}
            {visual.path && <div style={pill(PATH_COLOR)}>Path</div>}
          </div>
        )}
      </div>
      <div style={{ position: 'absolute', top: 1580, width: '100%', padding: '0 70px', boxSizing: 'border-box', textAlign: 'center', fontSize: 104, fontWeight: 900, lineHeight: 1.15, textShadow: '0 4px 0 rgba(0,0,0,0.6), 0 8px 28px rgba(0,0,0,0.55)' }}>
        {line.map(word => (
          <span key={word.start} style={{ color: time >= word.start && time < word.end ? '#ffe14d' : 'white' }}>{word.text} </span>
        ))}
      </div>
      {disclosure}
    </AbsoluteFill>
  );
};
