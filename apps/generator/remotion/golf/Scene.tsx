import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { Vector3 } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { Golfer, IMPACT_SECONDS } from './Golfer';
import { type Camera, type Visual, shotOf } from './visual';

const CAMERAS: Record<Camera, { from: Vector3; to: Vector3; target: Vector3 }> = {
  down_the_line: { from: new Vector3(-0.8, 1.48, 4.7), to: new Vector3(-0.48, 1.16, 4.1), target: new Vector3(-0.32, 1.03, 0) },
  face_on: { from: new Vector3(4.2, 1.15, 0.55), to: new Vector3(3.6, 1.25, -0.35), target: new Vector3(-0.62, 1.08, 0) },
  overhead: { from: new Vector3(-0.3, 6.4, 0.35), to: new Vector3(-0.3, 5.6, 0.35), target: new Vector3(-0.3, 0, 0.35) },
};

const FLIGHT_SECONDS = 3.4;
const CARRY_METERS = 210;
const APEX_METERS = 28;
const APEX_AT = 0.65; // fraction of carry where the ball peaks
const LAUNCH_SLOPE = 1.1; // initial climb in Hermite units: about a 13 degree launch
const BALL_RADIUS = 0.04;
const TRACER_POINTS = 32;
const TRACER_PIXELS = 9;
const ARROW_EXAGGERATION = 3; // 4 degrees is invisible from overhead

// Height as a fraction of the apex: a shallow launch that flattens at the apex (cubic Hermite),
// then a steeper fall. A symmetric parabola climbs too fast and fills the frame near the camera.
function heightAt(s: number) {
  if (s > APEX_AT) return 1 - ((s - APEX_AT) / (1 - APEX_AT)) ** 2;
  const x = s / APEX_AT;
  return LAUNCH_SLOPE * x + (3 - 2 * LAUNCH_SLOPE) * x ** 2 + (LAUNCH_SLOPE - 2) * x ** 3;
}

function ballAt(visual: Visual, s: number) {
  const { startDegrees, curveMeters } = shotOf(visual.face, visual.path);
  return new Vector3(
    CARRY_METERS * s * Math.tan((startDegrees * Math.PI) / 180) + curveMeters * s * s,
    BALL_RADIUS + APEX_METERS * heightAt(s),
    -CARRY_METERS * s,
  );
}

function Rig({ camera, time }: { camera: Camera; time: number }) {
  const { camera: view, scene, gl, size } = useThree();
  const preset = CAMERAS[camera];
  const t = Math.min(time / 5, 1);
  view.position.lerpVectors(preset.from, preset.to, t * t * (3 - 2 * t));
  if (camera === 'overhead') view.up.set(0, 0, -1);
  else view.up.set(0, 1, 0);
  view.lookAt(preset.target);
  scene.environmentIntensity = 0.4;
  scene.environmentRotation.y = 0.104 * Math.PI * 2;

  const { composer, lens } = useMemo(() => {
    const composer = new EffectComposer(gl);
    composer.addPass(new RenderPass(scene, view));
    const ao = new GTAOPass(scene, view, size.width, size.height);
    ao.updateGtaoMaterial({ radius: 0.23, thickness: 0.15, samples: 8 });
    ao.blendIntensity = 0.6;
    composer.addPass(ao);
    const lens = new BokehPass(scene, view, { aperture: 0.0009, maxblur: 0.003 });
    composer.addPass(lens);
    composer.addPass(new OutputPass());
    return { composer, lens };
  }, [gl, scene, view, size.width, size.height]);
  useEffect(() => () => {
    for (const pass of composer.passes) pass.dispose();
    composer.dispose();
  }, [composer]);
  useFrame(() => {
    lens.enabled = camera !== 'overhead';
    lens.materialBokeh.uniforms.focus.value = view.position.distanceTo(preset.target);
    composer.render(0);
  }, 1);
  return null;
}

// Fixed pixel width at any distance, like a broadcast shot tracer.
function Tracer({ visual, s }: { visual: Visual; s: number }) {
  const size = useThree(state => state.size);
  const line = useMemo(() => new Line2(new LineGeometry(), new LineMaterial({ color: 0xffd54a, linewidth: TRACER_PIXELS })), []);
  (line.material as LineMaterial).resolution.set(size.width, size.height);
  const geometry = new LineGeometry();
  geometry.setPositions(Array.from({ length: TRACER_POINTS }, (_, i) => ballAt(visual, (s * i) / (TRACER_POINTS - 1)).toArray()).flat());
  line.geometry.dispose();
  line.geometry = geometry;
  line.visible = s > 0.004;
  return <primitive object={line} />;
}

function Arrow({ degrees, length, color }: { degrees: number; length: number; color: string }) {
  const angle = (-degrees * ARROW_EXAGGERATION * Math.PI) / 180;
  return (
    <group rotation={[0, angle, 0]} position={[0, 0.02, 0]}>
      <mesh position={[0, 0, -length / 2]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.05, length]} />
        <meshBasicMaterial color={color} />
      </mesh>
      <mesh position={[0, 0, -length]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.1, 3, Math.PI / 2]} />
        <meshBasicMaterial color={color} />
      </mesh>
    </group>
  );
}

export const PATH_COLOR = '#3fa9f5';
export const FACE_COLOR = '#ff8a1f';

/** Seconds since the beat started; each swing beat hits a fresh ball. */
export function GolfScene({ visual, beatTime, opening }: { visual: Visual; beatTime: number; opening: boolean }) {
  // Open on the visible flight tracer, not the address pose.
  const swingTime = opening && visual.swing ? beatTime + IMPACT_SECONDS + FLIGHT_SECONDS / 3 : beatTime;
  const flightTime = visual.swing ? swingTime - IMPACT_SECONDS : -1;
  const progress = Math.min(Math.max(flightTime / FLIGHT_SECONDS, 0), 1);
  const s = 1 - (1 - progress) ** 1.7;
  const ball = ballAt(visual, s);
  const shot = shotOf(visual.face, visual.path);
  // From above, a ball climbing past the camera draws a meaningless streak; the arrows tell that story.
  const overhead = visual.camera === 'overhead';

  return (
    <>
      <Rig camera={visual.camera} time={beatTime} />
      <pointLight position={[0, 2.6, 2.3]} intensity={8} distance={5} />
      <directionalLight
        position={[8, 8, -5]}
        intensity={3.1}
        castShadow
        shadow-bias={-0.00015}
        shadow-normalBias={0.008}
        shadow-radius={4}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-4}
        shadow-camera-right={4}
        shadow-camera-top={4}
        shadow-camera-bottom={-4}
      />
      <Golfer swingTime={visual.swing ? swingTime : null} />
      {(!overhead || s === 0) && (
        <mesh position={ball} castShadow>
          <sphereGeometry args={[BALL_RADIUS, 16, 12]} />
          <meshStandardMaterial color="#ffffff" />
        </mesh>
      )}
      {!overhead && <Tracer visual={visual} s={s} />}
      {overhead && visual.path && <Arrow degrees={shot.pathDegrees} length={1.1} color={PATH_COLOR} />}
      {overhead && visual.face && <Arrow degrees={shot.faceDegrees} length={0.9} color={FACE_COLOR} />}
    </>
  );
}
