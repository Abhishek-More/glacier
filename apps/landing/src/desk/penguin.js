// The Glacier penguin as a solid figure: the pixel drawing seen from the front, rounded out into blocks on every side.
// It stands on y = 0 facing +z and is 14 blocks tall.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const NAVY = '#1f3a9e', WHITE = '#ffffff', ORANGE = '#ff8a2b', BLACK = '#0b0f1e';
// One row per layer from the top. k: navy, w: white, x: eye
const HEAD = ['kkkkkk', 'kkkkkkkk', 'kkwwkkwwkk', 'kwwwwwwwwk', 'kwxwwwwxwk', 'kwwwwwwwwk', 'kwwwwwwwwk'];
const BODY = ['kwwwwwwwwk', 'kwwwwwwwwk', 'kwwwwwwwwk', 'kwwwwwwwwk', 'kwwwwwwk', 'kkwwwwkk'];

const block = new RoundedBoxGeometry(1, 1, 1, 1, 0.13);
const filling = new THREE.BoxGeometry(1, 1, 1);
const material = new THREE.MeshStandardMaterial({ roughness: 0.5 });
const SIDES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

// Fill each row as an oval slice.
function solid(rows, top) {
  const cells = new Map();
  rows.forEach((row, j) => {
    const half = row.length / 2;
    [...row].forEach((c, i) => {
      const x = i + 0.5 - half;
      const depth = Math.round(half * 0.86 * Math.sqrt(1 - (x / (half + 0.35)) ** 2));
      for (let z = -depth; z <= depth; z++) cells.set([x, top - j - 0.5, z].join(), z > 0 ? c : 'k');
    });
  });
  const colours = { k: NAVY, w: WHITE, x: BLACK };
  return [...cells].map(([key, c]) => [...key.split(',').map(Number), colours[c]]);
}

// The blocks you could see, slightly apart, around a filling that closes the gaps between them. The filling runs on
// into the next block and stops short of the surface, so the gaps look like grooves.
// joint: a box that reaches into the part next to this one, [x, y, z, width, height, depth, colour]
function build(cells, joint) {
  const taken = new Set(cells.map(([x, y, z]) => [x, y, z].join()));
  const open = ([x, y, z]) => SIDES.map(([a, b, c]) => !taken.has([x + a, y + b, z + c].join()));
  const seen = cells.filter(cell => open(cell).includes(true));
  const m = new THREE.Matrix4(), colour = new THREE.Color();

  const mesh = new THREE.InstancedMesh(block, material, seen.length);
  seen.forEach(([x, y, z, c], i) => {
    mesh.setMatrixAt(i, m.makeScale(0.95, 0.95, 0.95).setPosition(x, y, z));
    mesh.setColorAt(i, colour.set(c));
  });

  const core = new THREE.InstancedMesh(filling, material, cells.length + (joint ? 1 : 0));
  cells.forEach((cell, i) => {
    const [px, nx, py, ny, pz, nz] = open(cell).map(o => o ? 0.4 : 0.5);
    m.makeScale(px + nx, py + ny, pz + nz).setPosition(cell[0] + (px - nx) / 2, cell[1] + (py - ny) / 2, cell[2] + (pz - nz) / 2);
    core.setMatrixAt(i, m);
    core.setColorAt(i, colour.set(cell[3] === BLACK ? WHITE : cell[3]).multiplyScalar(0.7)); // eyes blink to white
  });
  if (joint) {
    const [x, y, z, w, h, d, c] = joint;
    core.setMatrixAt(cells.length, m.makeScale(w, h, d).setPosition(x, y, z));
    core.setColorAt(cells.length, colour.set(c).multiplyScalar(0.7));
  }
  mesh.add(core);
  mesh.castShadow = mesh.receiveShadow = core.receiveShadow = true;
  mesh.userData.seen = seen;
  return mesh;
}

const box = (xs, ys, zs, c) => xs.flatMap(x => ys.flatMap(y => zs.map(z => [x, y, z, c])));
const at = (mesh, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); g.add(mesh); return g; };

export function makePenguin(size) {
  const beak = [...box([-0.5, 0.5], [1.5], [5, 6], ORANGE), ...box([-1.5, 1.5], [1.5], [5], ORANGE), ...box([-0.5, 0.5], [0.5], [5], ORANGE)];
  const tail = [...box([-0.5, 0.5], [1.5], [-5], NAVY), ...box([-0.5, 0.5], [2.5], [-5], NAVY)];
  const foot = box([-1, 0, 1], [0.5], [-1, 0, 1, 2], ORANGE);

  const root = new THREE.Group();
  root.scale.setScalar(size);
  const torso = at(build([...solid(BODY, 6), ...tail], [0, 6, 0, 6.4, 1.4, 5.6, NAVY]), 0, 1, 0);
  const head = at(build([...solid(HEAD, 7), ...beak]), 0, 7, 0);
  // Flippers hang from the shoulder.
  const flipper = side => at(build([...box([side * 0.5], [-0.5, -1.5, -2.5, -3.5], [-1, 0, 1], NAVY), ...box([side * 1.5], [-1.5, -2.5, -3.5], [-1, 0, 1], NAVY)]), side * 5, 6.5, 0);
  const left = flipper(-1), right = flipper(1);
  const feet = [-1, 1].map(side => at(build(foot, [0, 1, -0.5, 2.4, 1, 2, ORANGE]), side * 2.5, 0, 1));
  const upper = new THREE.Group();
  upper.add(torso, head, left, right);
  root.add(upper, ...feet);

  const headMesh = head.children[0], eyes = headMesh.userData.seen.flatMap(([, , , c], i) => c === BLACK ? [i] : []);
  const white = new THREE.Color(WHITE), black = new THREE.Color(BLACK);
  let shut = false;
  const blink = on => {
    if (on === shut) return;
    shut = on;
    for (const i of eyes) headMesh.setColorAt(i, on ? white : black);
    headMesh.instanceColor.needsUpdate = true;
  };

  const me = { root, upper, head, left, right, walk: 0, stride: 0, hop: -1, flying: false, look: 0, seed: Math.random() * 10, flap: 0 };
  // look: where to turn the head, in radians from straight ahead. moving: 0 standing to 1 walking
  me.update = (time, dt, moving, look) => {
    me.stride += (moving - me.stride) * Math.min(1, dt * 10);
    me.walk += dt * 13 * me.stride;
    const step = Math.sin(me.walk) * me.stride;
    const breath = Math.sin((time + me.seed) * 2.2);
    if (me.hop >= 0) me.hop = me.hop > 1 ? -1 : me.hop + dt * 1.7;
    const air = me.hop < 0 ? 0 : Math.sin(Math.min(me.hop, 1) * Math.PI);

    upper.position.y = air * 9 + Math.abs(step) * 0.5;
    upper.rotation.z = step * 0.13;
    upper.scale.y = 1 + breath * 0.012 + air * 0.04;
    feet.forEach((f, i) => {
      const lift = Math.max(0, i ? step : -step);
      f.position.y = air * 9 + lift * 1.3;
      f.rotation.x = -lift * 0.35 + air * 0.5;
    });
    me.look += (look - me.look) * Math.min(1, dt * 5);
    head.rotation.y = me.look;
    head.rotation.z = Math.sin((time + me.seed) * 0.7) * 0.05;
    me.flap += ((me.hop >= 0 || me.flying ? 1 : 0) - me.flap) * Math.min(1, dt * 12);
    const spread = 0.12 + breath * 0.04 + me.stride * 0.3 + me.flap * (1.5 + Math.sin(time * 38) * 0.5);
    left.rotation.z = -spread;
    right.rotation.z = spread;
    blink((time + me.seed) % 4.3 < 0.13);
  };
  return me;
}
