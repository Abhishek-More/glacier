import { Composition } from 'remotion';
import { FPS, Short, type ShortProps } from './Short';

const defaults: ShortProps = {
  hook: 'Chalk all over your backpack?',
  duration: 5,
  narrated: false,
  affiliate: false,
  words: [],
  beats: [{ start: 0, end: 5, visual: { camera: 'cord_lock' } }],
};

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
