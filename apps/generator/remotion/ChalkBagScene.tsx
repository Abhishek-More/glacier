import { useFrame } from '@react-three/fiber';
import { useMemo } from 'react';
import { CanvasTexture, DoubleSide, LatheGeometry, MathUtils, SRGBColorSpace, Vector2 } from 'three';
import type { Script } from '../src/script';

type Shot = Extract<Script, { niche: 'bouldering' }>['beats'][number]['visual']['camera'];
const ink = '#172332';
const lime = '#d1fa52';
const tau = Math.PI * 2;

// Radius and height in the bag's cross section. Pleats gather toward the drawcord.
function fabric(profile: number[][], pleats: number) {
  const geometry = new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), 144);
  const points = geometry.attributes.position;
  for (let i = 0; i < points.count; i++) {
    const angle = tau * Math.floor(i / profile.length) / 144;
    const fold = Math.sin(angle * pleats + points.getY(i) * 3) + 0.4 * Math.sin(angle * 7);
    const scale = 1 + fold * profile[i % profile.length][2];
    points.setXYZ(i, points.getX(i) * scale, points.getY(i), points.getZ(i) * scale);
  }
  geometry.computeVertexNormals();
  return geometry;
}

const shell = fabric([[0.68, 0.23, 0], [0.73, 0.34, 0.02], [0.79, 0.92, 0.03], [0.78, 1.43, 0.02], [0.8, 1.59, 0]], 13);
const sleeve = fabric([[0.77, 1.6, 0], [0.72, 1.49, 0.015], [0.65, 1.29, 0.04], [0.61, 1.07, 0.04]], 24);
const chalk = fabric([[0.65, 1.08, 0], [0.48, 1.13, 0.08], [0.3, 1.1, 0.15], [0, 1.15, 0]], 9);

function ripstop() {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ff642a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#72322135';
  for (let i = 0; i < canvas.width; i += 16) ctx.fillRect(i, 0, 1, canvas.height);
  for (let i = 0; i < canvas.height; i += 16) ctx.fillRect(0, i, canvas.width, 1);
  ctx.strokeStyle = '#ffdb99';
  ctx.lineWidth = 3;
  ctx.setLineDash([8, 6]);
  ctx.strokeRect(6, 48, 2036, 412);
  // The lathe's UV seam is at the front. Draw the woven patch across both edges.
  for (const x of [0, 2048]) {
    ctx.fillStyle = ink;
    ctx.fillRect(x - 120, 150, 240, 185);
    ctx.strokeRect(x - 110, 160, 220, 165);
    ctx.fillStyle = '#fff1cd';
    ctx.beginPath();
    ctx.moveTo(x - 79, 284);
    ctx.lineTo(x - 19, 188);
    ctx.lineTo(x + 11, 235);
    ctx.lineTo(x + 33, 208);
    ctx.lineTo(x + 78, 284);
    ctx.fill();
    ctx.fillStyle = lime;
    ctx.beginPath();
    ctx.arc(x + 65, 195, 13, 0, tau);
    ctx.fill();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function Bag({ closed, ball }: { closed: number; ball: number | null }) {
  const texture = useMemo(ripstop, []);
  const liner = useMemo(() => fabric([
    [0.75, 1.56, 0], [0.7, 1.44, 0.02], [0.67 - 0.32 * closed, 1.38, 0.065], [0.62 * (1 - closed), 1.32, 0.12],
  ], 24), [closed]);
  const cord = 0.37 + closed * 0.52;
  return <group>
    <mesh geometry={shell} castShadow receiveShadow><meshStandardMaterial map={texture} /></mesh>
    <mesh position-y={0.17} castShadow><cylinderGeometry args={[0.75, 0.66, 0.34, 64]} /><meshStandardMaterial color={ink} /></mesh>
    <mesh geometry={sleeve}><meshStandardMaterial color={ink} side={DoubleSide} /></mesh>
    <mesh geometry={liner} receiveShadow><meshStandardMaterial color="#344962" side={DoubleSide} /></mesh>
    <mesh geometry={chalk} receiveShadow><meshStandardMaterial color="#fffdfa" side={DoubleSide} /></mesh>
    <mesh position-y={1.58} rotation-x={Math.PI / 2} castShadow><torusGeometry args={[0.786, 0.072, 16, 96]} /><meshStandardMaterial color={ink} /></mesh>
    <mesh position-y={1.63} rotation-x={Math.PI / 2}><torusGeometry args={[0.823, 0.014, 8, 96]} /><meshStandardMaterial color={lime} /></mesh>
    <group rotation-y={0.96}>
      <group position={[0, 1.45, 0.8]} rotation-x={0.7}>
        {[-0.04, 0.04].map(x => <mesh key={x} position={[x, 0, cord / 2]} rotation-x={Math.PI / 2}>
          <cylinderGeometry args={[0.018, 0.018, cord, 10]} /><meshStandardMaterial color={lime} />
        </mesh>)}
        <mesh position-z={cord} rotation-x={Math.PI / 2}><torusGeometry args={[0.04, 0.018, 8, 20, Math.PI]} /><meshStandardMaterial color={lime} /></mesh>
        <mesh position-z={0.28 - closed * 0.18} rotation-x={-0.7} castShadow>
          <capsuleGeometry args={[0.085, 0.12]} /><meshStandardMaterial color={ink} />
        </mesh>
      </group>
    </group>
    {ball !== null && <group position-y={ball}>
      <mesh castShadow scale={[1, 0.9, 1]}><sphereGeometry args={[0.46, 40, 32]} /><meshStandardMaterial color="#fff9e6" /></mesh>
      <mesh position-y={0.42}><cylinderGeometry args={[0.14, 0.06, 0.19, 16]} /><meshStandardMaterial color="#eee9de" /></mesh>
      <mesh position-y={0.39} rotation-x={Math.PI / 2}><torusGeometry args={[0.093, 0.03]} /><meshStandardMaterial color="#fa6022" /></mesh>
    </group>}
  </group>;
}

const holds = [
  [-2.4, 2.1, 0.75, '#ef6040'], [-1.3, 3.6, -0.5, lime], [1.5, 3, -0.9, '#ff815a'],
  [2.1, 1.4, -0.3, lime], [-0.3, 1.2, 1, '#98baff'], [0.55, 4.2, 0.18, '#98baff'],
] as const;

function Gym() {
  return <>
    <mesh rotation-x={-Math.PI / 2} receiveShadow><planeGeometry args={[30, 30]} /><meshStandardMaterial color="#26384e" /></mesh>
    <group position-z={-3.6} rotation-x={0.12}>
      <mesh receiveShadow><planeGeometry args={[28, 16]} /><meshStandardMaterial color="#527684" /></mesh>
      {holds.map(([x, y, angle, color]) => <group key={x} position={[x, y, 0]} rotation-z={angle}>
        <mesh scale={[0.56, 0.28, 0.24]} castShadow><icosahedronGeometry args={[1, 1]} /><meshStandardMaterial flatShading color={color} /></mesh>
        <mesh position-z={0.235}><circleGeometry args={[0.045, 6]} /><meshStandardMaterial color={ink} /></mesh>
      </group>)}
    </group>
  </>;
}

// Director presets: elevation, orbit, distance and point of interest.
const shots: Record<Shot, [number, number, number, number]> = {
  spill: [0.43, 0.12, 5.7, 0.86], open_rim: [0.96, -0.23, 4.6, 1.27],
  cord_lock: [0.88, 0.75, 4.45, 1.27], gap: [1.48, 0.25, 3.65, 1.4],
  chalk_ball: [0.59, -0.12, 5.3, 1.38], packed: [1.1, 0.38, 5.1, 1.08],
};

export function ChalkBagScene({ shot, progress }: { shot: Shot; progress: number }) {
  const ease = MathUtils.smoothstep;
  const [elevation, orbit, distance, focus] = shots[shot];
  useFrame(({ camera }) => {
    const tilt = elevation - (shot === 'packed' ? 0.74 : 0.15) * progress;
    const turn = orbit + (progress - 0.5) * 0.65;
    const radius = distance * (1 - 0.12 * progress);
    camera.position.set(Math.sin(turn) * Math.cos(tilt) * radius, focus + Math.sin(tilt) * radius, Math.cos(turn) * Math.cos(tilt) * radius);
    camera.lookAt(0, focus, 0);
  });
  const closed = shot === 'packed' ? 1 : shot === 'gap' ? 0.73 : shot === 'cord_lock' ? ease(progress, 0.33, 0.77) : 0;
  const ball = shot === 'chalk_ball' ? 2.46 - 1.03 * ease(progress, 0.38, 0.85) : null;
  const spill = shot === 'spill' ? ease(progress, 0.12, 0.56) : 0;
  return <>
    <color attach="background" args={['#26384e']} />
    <hemisphereLight args={['#fff9eb', '#96b5ed', 1.55]} />
    <directionalLight position={[-3, 6, 3]} intensity={2.6} castShadow shadow-mapSize={[1536, 1536]} shadow-normalBias={0.005} shadow-bias={-0.0003} />
    <directionalLight position={[2, 3, -3]} color="#d5efff" intensity={2.3} />
    <Gym />
    <group position-x={-0.73 * spill} position-y={0.69 * Math.sin(1.48 * spill)} rotation-z={-1.48 * spill}>
      <Bag closed={closed} ball={ball} />
    </group>
    {spill > 0 && <group position={[0.85, 0.01, 0.35]} scale={ease(progress, 0.42, 0.8)}>
      <mesh scale={[0.65, 0.12, 0.63]}><icosahedronGeometry args={[1, 1]} /><meshStandardMaterial color="#fffefe" flatShading /></mesh>
      {Array.from({ length: 45 }, (_, i) => <mesh key={i} position={[Math.sin(i * 7) * (i / 45), 0, Math.cos(i * 5) * (i / 41)]}>
        <icosahedronGeometry args={[0.02 + (i % 5) * 0.009]} /><meshStandardMaterial />
      </mesh>)}
    </group>}
  </>;
}
