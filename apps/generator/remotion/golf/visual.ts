// The golf world's vocabulary. Scripts pick from these; the renderer derives everything else.
// Right-handed golfer, target straight down -z, angles in degrees with positive meaning right.

export const CAMERAS = ['down_the_line', 'face_on', 'overhead'] as const;
export const FACES = ['open', 'square', 'closed'] as const;
export const PATHS = ['out_to_in', 'straight', 'in_to_out'] as const;
export const TONES = ['bad', 'good', 'neutral'] as const;

export type Camera = (typeof CAMERAS)[number];
export type Face = (typeof FACES)[number];
export type Path = (typeof PATHS)[number];
export type Tone = (typeof TONES)[number];

export type Visual = {
  camera: Camera;
  swing: boolean;
  face?: Face;
  path?: Path;
  label?: { text: string; tone: Tone };
};

export type TimedBeat = { start: number; end: number; visual: Visual };

const FACE_DEGREES: Record<Face, number> = { open: 4, square: 0, closed: -4 };
const PATH_DEGREES: Record<Path, number> = { out_to_in: -4, straight: 0, in_to_out: 4 };

// Ball flight laws: the ball starts mostly where the face points and curves away from the path.
// Trackman: 5 degrees face-to-path curves a tour drive about 44 yards (~8 m per degree).
export function shotOf(face: Face = 'square', path: Path = 'straight') {
  const faceDegrees = FACE_DEGREES[face];
  const pathDegrees = PATH_DEGREES[path];
  return {
    faceDegrees,
    pathDegrees,
    startDegrees: 0.85 * faceDegrees + 0.15 * pathDegrees,
    curveMeters: 8 * (faceDegrees - pathDegrees),
  };
}
