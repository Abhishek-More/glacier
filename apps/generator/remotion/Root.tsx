import { Composition } from 'remotion';
import { FPS, Short, type ShortProps } from './Short';

const defaults: ShortProps = { hook: 'Preview', duration: 3, words: [{ text: 'Preview', start: 0, end: 1 }] };

export const Root = () => (
  <Composition
    id="Short"
    component={Short}
    width={1080}
    height={1920}
    fps={FPS}
    durationInFrames={defaults.duration * FPS}
    defaultProps={defaults}
    calculateMetadata={({ props }) => ({ durationInFrames: Math.ceil(props.duration * FPS) })}
  />
);
