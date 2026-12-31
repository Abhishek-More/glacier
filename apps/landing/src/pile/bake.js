// Works out where the cards end up and how each reply drops onto them, and saves it as pile.json for the page.
// Run it after changing comments.js or anything here: node src/pile/bake.js
import { writeFileSync } from 'node:fs';
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CAMERA, COMMENTS, REPLIES, SENT, SIZE, SPOT, THICK, WAITING, WIDTH, lines, tall } from './comments.js';

const CARDS = 190;
const SETTLED = 7, DEEP = 7, LEAP = 0.6; // when the heap lies still. How deep the penguin ends up, in blocks. How far above that it jumps
const FINE = 500, TURN = 2000; // how finely positions and rotations are stored

await RAPIER.init();
let seed = 57;
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const spread = () => (random() + random() + random()) / 1.5 - 1;

const world = new RAPIER.World({ x: 0, y: -20, z: 0 });
world.timestep = 1 / 60;
world.createCollider(RAPIER.ColliderDesc.cuboid(40, 0.5, 40).setTranslation(0, -0.5, 0).setFriction(1));
const penguin = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(SPOT[0], 0, SPOT[1]));
world.createCollider(RAPIER.ColliderDesc.cuboid(3.4 * SIZE, 6.8 * SIZE, 3 * SIZE).setTranslation(0, 7 * SIZE, 0).setFriction(0.4), penguin);

const cards = [];
const add = (size, reply, x, y, z, turn, push = 0) => {
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z).setRotation(turn).setLinvel(0, push, 0).setLinearDamping(0.15).setAngularDamping(1.4).setCcdEnabled(true));
  world.createCollider(RAPIER.ColliderDesc.cuboid(WIDTH / 400, THICK / 2, tall(size) / 400).setFriction(0.9).setRestitution(0.03), body);
  cards.push({ body, size, reply });
};
const euler = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));

// Every other frame is kept, which makes 30 a second.
const pose = ({ body }) => {
  const p = body.translation(), q = body.rotation();
  return [p.x * FINE, p.y * FINE, p.z * FINE, q.x * TURN, q.y * TURN, q.z * TURN, q.w * TURN].map(Math.round);
};
const record = (seconds, move) => {
  const before = cards.map(pose), tracks = [];
  for (let step = 0; step < seconds * 60; step++) {
    move?.(step / 60);
    world.step();
    if (step % 2) continue;
    cards.forEach((card, i) => (tracks[i] ??= { start: step / 2, poses: [] }).poses.push(pose(card)));
  }
  return tracks.map(({ start, poses }, card) => {
    // Leave out the time a card lies still, before and after it moves.
    const same = (a, b) => a.every((v, k) => Math.abs(v - b[k]) < 3);
    const last = poses.at(-1);
    while (poses.length > 1 && same(poses.at(-2), last)) poses.pop();
    poses[poses.length - 1] = last;
    while (poses.length > 1 && same(poses[0], before[card])) { poses.shift(); start++; }
    if (poses.length === 1 && same(poses[0], before[card])) return null;
    // Only the changes, which compress far better
    let previous = [0, 0, 0, 0, 0, 0, 0];
    return [card, start, ...poses.flatMap(p => { const change = p.map((v, k) => v - previous[k]); previous = p; return change; })];
  }).filter(Boolean);
};

// A few land around the penguin and on its head, then all the rest at once.
const pool = [...COMMENTS.map(c => [lines(c[3]), 0]), ...COMMENTS.map(c => [lines(c[3]), 0])];
let poured = 0;
const due = t => t < 1.3 ? Math.floor(t / 0.42) : 3 + (t - 1.3) ** 1.35 * 88;
const pour = t => {
  while (poured < Math.min(CARDS, due(t))) {
    const reply = poured % 8 === 5, size = reply ? lines(REPLIES[(poured >> 3) % REPLIES.length]) : pool[(poured * 37) % pool.length][0];
    const [x, z] = poured < 3 ? [[0.1, 0.05], [-1.3, 0.5], [1.2, 0.3]][poured] : [spread() * 5.2, spread() * 2.5 + 0.25];
    add(size, reply, SPOT[0] + x, 9 + random() * 1.5, SPOT[1] + z, euler((random() - 0.5) * 0.6, (random() - 0.5) * 1.1, (random() - 0.5) * 0.6), -6);
    poured++;
  }
};
const camera = new THREE.PerspectiveCamera(CAMERA.fov, CAMERA.size[0] / CAMERA.size[1], 0.05, 60);
camera.position.fromArray(CAMERA.eye);
camera.lookAt(...CAMERA.target);
camera.updateMatrixWorld();

const boxes = () => cards.map(({ body, size }) => {
  const box = new THREE.Mesh(new THREE.BoxGeometry(WIDTH / 200, THICK, tall(size) / 200));
  box.position.copy(body.translation());
  box.quaternion.copy(body.rotation());
  box.updateMatrixWorld();
  return box;
});
const heapAt = (x, z) => new THREE.Raycaster(new THREE.Vector3(x, 20, z), new THREE.Vector3(0, -1, 0)).intersectObjects(boxes())[0]?.point.y ?? 0;

// The heap settles on top of the penguin. Then it stirs once and jumps out, which shapes the hole it stands in.
for (let step = 0; step < SETTLED * 60; step++) {
  pour(step / 60);
  world.step();
}
const top = heapAt(...SPOT) - DEEP * SIZE, speed = Math.sqrt(40 * (top + LEAP)), air = (speed + Math.sqrt(40 * LEAP)) / 20;
const heights = [];
const rise = record(4, t => {
  const s = t - 0.45;
  const y = s < 0 ? 0.1 * Math.sin(Math.PI * Math.min(1, t / 0.28)) : s < air ? speed * s - 10 * s * s : top;
  penguin.setNextKinematicTranslation({ x: SPOT[0], y, z: SPOT[1] });
  heights.push(Math.round(y * FINE));
});
const rest = cards.map(pose), segments = [];

// Each reply starts out of sight above the section, tilted a little, and drops from there.
WAITING.forEach((_, i) => {
  const [x, z] = [[-0.8, 1.4], [0.3, 1.25], [-0.35, 1.75], [0.35, 1.6], [-0.9, 1.15]][i]; // near the middle, so phones show it too
  add(SENT, true, SPOT[0] + x, 9.6, SPOT[1] + z, euler(0.75, [0.25, -0.3, 0.15, -0.2, 0.3][i], [-0.35, 0.3, 0.25, -0.3, 0.35][i]), -4);
  segments.push(record(2.6));
});

// Hand out the comments so the ones in plain view are all different. face: which way round to print it, so none is
// blank or upside down. 1: on the underside, 2: turned around
const seen = cards.map(() => 0), solid = boxes(), ray = new THREE.Raycaster();
for (let i = 0; i < 120; i++) for (let j = 0; j < 90; j++) {
  ray.setFromCamera(new THREE.Vector2(i / 60 - 1, 1 - j / 45), camera);
  const hit = ray.intersectObjects(solid)[0];
  if (hit) seen[solid.indexOf(hit.object)]++;
}
const words = [...COMMENTS.map(c => c[3]), ...REPLIES], next = {};
const looks = cards.map(() => null);
for (const i of cards.map((_, i) => i).sort((a, b) => seen[b] - seen[a])) {
  const { body, size, reply } = cards[i], turn = new THREE.Quaternion().copy(body.rotation());
  const under = new THREE.Vector3(0, 1, 0).applyQuaternion(turn).y < 0;
  const flip = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), under ? Math.PI : 0);
  const around = new THREE.Vector3(0, 0, -1).applyQuaternion(flip).applyQuaternion(turn).z > 0;
  const fits = words.map((w, k) => k).filter(k => lines(words[k]) === size && k >= COMMENTS.length === reply);
  const key = `${size}${reply}`;
  next[key] ??= 0;
  looks[i] = i < CARDS ? [fits[next[key]++ % fits.length], under + around * 2] : null;
}

const out = JSON.stringify({ fine: FINE, turn: TURN, looks: looks.slice(0, CARDS), heights: heights.filter((_, step) => step % 2 === 0), rise, rest, segments });
writeFileSync(new URL('./pile.json', import.meta.url), out);
console.log(`${cards.length} cards, ${(out.length / 1024).toFixed(0)} KB, penguin ends at ${top.toFixed(2)}, highest card ${Math.max(...cards.map(c => c.body.translation().y)).toFixed(2)}`);
