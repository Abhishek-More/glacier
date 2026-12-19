import { AbsoluteFill, Audio, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';

export const FPS = 30;

export type Word = { text: string; start: number; end: number };
export type ShortProps = { hook: string; duration: number; words: Word[] };

const MAX_WORDS_PER_LINE = 3;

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

export const Short = ({ hook, words }: ShortProps) => {
  const time = useCurrentFrame() / useVideoConfig().fps;
  const lines = toLines(words);
  const index = lines.findLastIndex(line => line[0].start <= time);
  const line = index < 0 ? [] : lines[index];

  return (
    <AbsoluteFill style={{ background: 'linear-gradient(180deg, #0f3d2e 0%, #1f6b47 100%)', fontFamily: 'Helvetica Neue, Arial, sans-serif' }}>
      <Audio src={staticFile('voice.wav')} />
      <div style={{ position: 'absolute', top: 260, width: '100%', padding: '0 80px', boxSizing: 'border-box', textAlign: 'center', color: 'white', fontSize: 84, fontWeight: 800, lineHeight: 1.1 }}>
        {hook}
      </div>
      <div style={{ position: 'absolute', top: 1050, width: '100%', padding: '0 70px', boxSizing: 'border-box', textAlign: 'center', fontSize: 104, fontWeight: 900, lineHeight: 1.15, textShadow: '0 6px 24px rgba(0,0,0,0.45)' }}>
        {line.map(word => (
          <span key={word.start} style={{ color: time >= word.start && time < word.end ? '#ffe14d' : 'white' }}>{word.text} </span>
        ))}
      </div>
      <div style={{ position: 'absolute', bottom: 120, width: '100%', textAlign: 'center', color: 'rgba(255,255,255,0.7)', fontSize: 34 }}>
        AI-generated voice
      </div>
    </AbsoluteFill>
  );
};
