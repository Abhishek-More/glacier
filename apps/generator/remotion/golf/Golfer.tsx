import { useLoader } from '@react-three/fiber';
import { useMemo } from 'react';
import { staticFile } from 'remotion';
import { AnimationMixer, EquirectangularReflectionMapping, LoopOnce, type Mesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';

// Blender's scene export retains the frame 1 offset. Contact is keyed in prepare.py.
export const IMPACT_SECONDS = 36 / 30;

export function Golfer({ swingTime }: { swingTime: number | null }) {
  const model = useLoader(GLTFLoader, staticFile('golf/drive.glb'));
  const light = useLoader(HDRLoader, staticFile('golf/light.hdr'));
  light.mapping = EquirectangularReflectionMapping;
  const { scene, mixer, action } = useMemo(() => {
    const scene = clone(model.scene);
    scene.traverse(object => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      const name = Array.isArray(mesh.material) ? null : mesh.material.name;
      object.castShadow = name !== 'Turf' && name !== 'Sky';
      object.receiveShadow = name !== 'Sky';
      // A skinned mesh's bounds at address don't include its follow-through.
      object.frustumCulled = false;
    });
    const mixer = new AnimationMixer(scene);
    const action = mixer.clipAction(model.animations[0]).setLoop(LoopOnce, 1).play();
    action.clampWhenFinished = true;
    return { scene, mixer, action };
  }, [model]);

  // Remotion requests frames out of order, including seeks back from a held finish.
  action.paused = false;
  mixer.setTime(swingTime ?? 0);
  return (
    <>
      <primitive attach="environment" object={light} />
      <primitive object={scene} dispose={null} />
    </>
  );
}
