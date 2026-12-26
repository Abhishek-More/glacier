// The heap of comments, in 3D. How it falls was worked out beforehand by bake.js.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { makePenguin } from '../desk/penguin.js';
import { CAMERA, COMMENTS, REPLIES, SENT, SIZE, SPOT, THICK, WIDTH, lines, tall } from './comments.js';
import baked from './pile.json';

const SANS = '"Radio Canada Big", system-ui, sans-serif';
const COLOURS = ['#ff7a59', '#3fa57a', '#6c67ff', '#e4608f'], BLUE = '#2455e6';
const FPS = 30, COLUMNS = 8, ROOM = tall(3) + 4; // the height of one row of printed cards
const POP = baked.rises.findIndex(y => y > 0) / FPS;

const tracks = baked.segments.map(segment => new Map(segment.map(([card, start, ...changes]) => {
  for (let i = 7; i < changes.length; i++) changes[i] += changes[i - 7];
  return [card, { start, values: changes, count: changes.length / 7 }];
})));

// The same marks as Icons.astro, on a 24 pixel square
const fill = (x, colour, ...rect) => { x.fillStyle = colour; x.beginPath(); x.roundRect(...rect); x.fill(); };
const ICONS = {
  youtube(x) {
    fill(x, '#e52323', 1, 5, 22, 14, 4);
    x.fillStyle = 'white';
    x.fill(new Path2D('M10 9v6l5-3Z'));
  },
  instagram(x) {
    fill(x, '#ce3772', 2, 2, 20, 20, 6);
    x.strokeStyle = 'white';
    x.lineWidth = 1.5;
    x.beginPath();
    x.roundRect(5.5, 5.5, 13, 13, 4);
    x.moveTo(15.2, 12);
    x.arc(12, 12, 3.2, 0, 7);
    x.stroke();
    fill(x, 'white', 15, 7, 2, 2, 1);
  },
  facebook(x) {
    fill(x, '#2366d9', 1.5, 1.5, 21, 21, 10.5);
    x.fillStyle = 'white';
    x.fill(new Path2D('M13.6 23v-9h3l.5-3.5h-3.5V9c0-1.5.5-1.8 2-1.8h1.5V4.3c-5.5-.9-7.4.8-7.4 4.4v1.8H7V14h2.7v9Z'));
  },
};

function print(x, look) {
  const comment = COMMENTS[look], words = comment ? comment[3] : REPLIES[look - COMMENTS.length];
  x.fillStyle = comment ? 'white' : BLUE;
  x.fillRect(-2, -2, WIDTH + 4, ROOM);
  if (!comment) return printReply(x, words.split('\n'), 23);
  const [name, app, colour] = comment;
  x.fillStyle = COLOURS[colour];
  x.beginPath();
  x.arc(40, 42, 22, 0, 7);
  x.fill();
  x.fillStyle = 'white';
  x.font = `600 20px ${SANS}`;
  x.textAlign = 'center';
  x.fillText(name[0], 40, 49);
  x.textAlign = 'left';
  x.fillStyle = '#0e1430';
  x.font = `600 17px ${SANS}`;
  x.fillText(name, 76, 33);
  x.save();
  x.translate(84 + x.measureText(name).width, 18);
  x.scale(20 / 24, 20 / 24);
  ICONS[app](x);
  x.restore();
  x.font = `400 23px ${SANS}`;
  words.split('\n').forEach((line, i) => x.fillText(line, 76, 62 + i * 29));
}
function printReply(x, rows, size) {
  x.fillStyle = '#c9d7ff';
  x.font = `500 16px ${SANS}`;
  x.fillText('Crux Lab', 20, 32);
  x.fillStyle = 'white';
  x.font = `400 ${size}px ${SANS}`;
  rows.forEach((row, i) => x.fillText(row, 20, 40 + size * 0.96 + i * size * 1.26));
}
// Whatever was typed, in the biggest letters that fit
function fit(x, words) {
  for (let size = 23; ; size--) {
    x.font = `400 ${size}px ${SANS}`;
    const rows = [''];
    for (const word of words.split(/\s+/)) {
      const longer = `${rows.at(-1)} ${word}`.trim();
      if (x.measureText(longer).width > WIDTH - 40 && rows.at(-1)) rows.push(word);
      else rows[rows.length - 1] = longer;
    }
    if (size < 11 || (rows.length * size * 1.26 < 92 && rows.every(r => x.measureText(r).width <= WIDTH - 40))) return printReply(x, rows, size);
  }
}

const shape = height => {
  const s = new THREE.Shape(), r = 0.13, a = WIDTH / 400, b = height / 400;
  return s.moveTo(r - a, -b).lineTo(a - r, -b).absarc(a - r, r - b, r, -Math.PI / 2, 0).lineTo(a, b - r).absarc(a - r, b - r, r, 0, Math.PI / 2)
    .lineTo(r - a, b).absarc(r - a, b - r, r, Math.PI / 2, Math.PI).lineTo(-a, r - b).absarc(r - a, r - b, r, Math.PI, Math.PI * 1.5);
};
const BACK = new THREE.Matrix4().makeRotationZ(Math.PI); // cards are printed on both sides
const slab = s => new THREE.ExtrudeGeometry(s, { depth: THICK - 0.02, bevelSize: 0.008, bevelThickness: 0.01, bevelSegments: 2, curveSegments: 8 }).translate(0, 0, 0.01 - THICK / 2).rotateX(-Math.PI / 2);
// width and height: how much of the artwork one card takes up, from 0 to 1
const front = (s, height, width = 1, share = 1) => {
  const g = new THREE.ShapeGeometry(s, 8), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) g.attributes.uv.setXY(i, (p.getX(i) * 200 / WIDTH + 0.5) * width, (p.getY(i) * 200 / height - 0.5) * share);
  return g.rotateX(-Math.PI / 2).translate(0, THICK / 2 + 0.002, 0);
};

// detail: how sharply the cards are printed, from 0 to 1
export async function createPile(target, detail = 1) {
  await Promise.all([400, 500, 600].map(w => document.fonts.load(`${w} 20px ${SANS}`)));
  const renderer = new THREE.WebGLRenderer({ canvas: target, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#ffcf3f');
  const room = new THREE.PMREMGenerator(renderer);
  scene.environment = room.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.35;
  room.dispose();
  scene.add(new THREE.HemisphereLight('#ffffff', '#fff0c0', 0.95));
  const sun = new THREE.DirectionalLight('#fff6e8', 3);
  sun.position.set(-3.5, 8, 0.5);
  sun.target.position.set(1.5, 0, 2);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(2048);
  sun.shadow.radius = 2.5;
  sun.shadow.normalBias = 0.012;
  Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 5, bottom: -5, near: 0.1, far: 20 });
  scene.add(sun, sun.target);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ color: '#7a4a00', opacity: 0.3, toneMapped: false }));
  floor.receiveShadow = true;
  scene.add(floor);

  const texture = canvas => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  };
  const art = (columns, rows, scale) => {
    const c = document.createElement('canvas');
    c.width = columns * WIDTH * scale;
    c.height = rows * ROOM * scale;
    const x = c.getContext('2d');
    x.scale(scale, scale);
    return [c, x];
  };

  // Every comment is printed on one big sheet, and each card shows its own part.
  const rows = Math.ceil((COMMENTS.length + REPLIES.length) / COLUMNS), [sheet, x] = art(COLUMNS, rows, 0.8 + detail * 0.8);
  for (let look = 0; look < COMMENTS.length + REPLIES.length; look++) {
    x.save();
    x.translate(look % COLUMNS * WIDTH, Math.floor(look / COLUMNS) * ROOM);
    x.beginPath();
    x.rect(0, 0, WIDTH, ROOM);
    x.clip();
    print(x, look);
    x.restore();
  }
  const printed = new THREE.MeshStandardMaterial({ map: texture(sheet), roughness: 0.75 });
  printed.onBeforeCompile = shader => {
    shader.vertexShader = `attribute vec2 part;\n${shader.vertexShader}`.replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv += part;');
  };
  const paper = new THREE.MeshStandardMaterial({ roughness: 0.6 });

  const cards = baked.looks.map(([look, face]) => ({
    size: lines(COMMENTS[look]?.[3] ?? REPLIES[look - COMMENTS.length]), look, at: new THREE.Matrix4().makeScale(0, 0, 0),
    face: new THREE.Matrix4().makeRotationZ(face & 1 ? Math.PI : 0).multiply(new THREE.Matrix4().makeRotationY(face & 2 ? Math.PI : 0)),
  }));
  for (const size of [1, 2, 3]) {
    const mine = cards.filter(c => c.size === size), s = shape(tall(size));
    const slabs = new THREE.InstancedMesh(slab(s), paper, mine.length);
    const fronts = new THREE.InstancedMesh(front(s, tall(size), 1 / COLUMNS, tall(size) / ROOM / rows), printed, mine.length * 2);
    const parts = new Float32Array(mine.length * 4), colour = new THREE.Color();
    mine.forEach((card, i) => {
      Object.assign(card, { slabs, fronts, i });
      parts[i * 4] = parts[i * 4 + 2] = card.look % COLUMNS / COLUMNS;
      parts[i * 4 + 1] = parts[i * 4 + 3] = 1 - Math.floor(card.look / COLUMNS) / rows;
      slabs.setColorAt(i, colour.set(card.look < COMMENTS.length ? 'white' : BLUE));
    });
    fronts.geometry.setAttribute('part', new THREE.InstancedBufferAttribute(parts, 2));
    slabs.castShadow = slabs.receiveShadow = fronts.receiveShadow = true;
    slabs.frustumCulled = fronts.frustumCulled = false;
    scene.add(slabs, fronts);
  }

  const penguin = makePenguin(SIZE);
  penguin.root.position.set(SPOT[0], 0, SPOT[1]);
  penguin.root.rotation.y = -0.3;
  scene.add(penguin.root);

  // Where a card is at a moment, blended between the two nearest saved frames
  const one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), q = new THREE.Quaternion(), p2 = new THREE.Vector3(), q2 = new THREE.Quaternion(), turned = new THREE.Matrix4(), pose1 = new THREE.Matrix4();
  const read = ({ values }, i, position, turn) => {
    position.fromArray(values, i * 7).divideScalar(baked.fine);
    turn.fromArray(values, i * 7 + 3).normalize();
  };
  const pose = (track, frame, into) => {
    const at = Math.min(track.count - 1, Math.max(0, frame - track.start)), i = Math.floor(at);
    read(track, i, p, q);
    if (at > i) {
      read(track, i + 1, p2, q2);
      p.lerp(p2, at - i);
      q.slerp(q2, at - i);
    }
    return into.compose(p, q, one);
  };
  const place = (index, matrix) => {
    const card = cards[index];
    if (card.root) return card.root.matrix.copy(matrix);
    card.slabs.setMatrixAt(card.i, matrix);
    card.fronts.setMatrixAt(card.i * 2, turned.multiplyMatrices(matrix, card.face));
    card.fronts.setMatrixAt(card.i * 2 + 1, turned.multiply(BACK));
    card.slabs.instanceMatrix.needsUpdate = card.fronts.instanceMatrix.needsUpdate = true;
  };
  for (const [i, c] of cards.entries()) place(i, c.at);
  const show = (segment, frame) => {
    for (const [card, track] of tracks[segment]) if (cards[card] && frame >= track.start) place(card, pose(track, frame, pose1));
  };

  const camera = new THREE.PerspectiveCamera(CAMERA.fov, CAMERA.size[0] / CAMERA.size[1], 0.1, 60);
  camera.position.fromArray(CAMERA.eye);
  camera.lookAt(...CAMERA.target);

  // What's playing: which part, and since when. Parts can overlap when someone replies quickly.
  let playing = [], stale = true, view = [1, 1];
  const last = baked.rises.length - 1;
  const rise = frame => {
    const i = Math.min(last, frame), a = Math.floor(i);
    return (baked.rises[a] + (baked.rises[Math.min(last, a + 1)] - baked.rises[a]) * (i - a)) / baked.fine;
  };
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), look = new THREE.Vector3(), ball = new THREE.Sphere();
  let pointer = null, over = false, popped = false;

  return {
    // scale: page pixels for each of the camera's own. x, y: where the penguin's spot goes, from 0 to 1
    resize(width, height, sharpness, scale, x, y) {
      renderer.setPixelRatio(sharpness);
      renderer.setSize(width, height, false);
      const [w, h] = CAMERA.size;
      camera.clearViewOffset();
      camera.updateMatrixWorld();
      p.set(SPOT[0], rise(last), SPOT[1]).project(camera);
      camera.setViewOffset(w, h, (p.x + 1) / 2 * w - x * width / scale, (1 - p.y) / 2 * h - y * height / scale, width / scale, height / scale);
      view = [width, height];
      stale = true;
    },
    compile: () => renderer.compileAsync(scene, camera),
    start(now) { playing = [{ segment: 0, since: now }]; },
    finish() {
      show(0, Infinity);
      penguin.root.position.y = rise(last);
      popped = stale = true;
    },
    // Where a reply starts its drop, in page pixels: its middle and its width
    from(i) {
      pose(tracks[i + 1].get(baked.looks.length + i), 0, pose1);
      const [left, right, middle] = [-WIDTH / 400, WIDTH / 400, 0].map(x => {
        p.set(x, THICK / 2, 0).applyMatrix4(pose1).project(camera);
        return [(p.x + 1) / 2 * view[0], (1 - p.y) / 2 * view[1]];
      });
      return { x: middle[0], y: middle[1], width: right[0] - left[0], height: (right[0] - left[0]) * tall(SENT) / WIDTH };
    },
    send(i, words, now) {
      const [sheet, x] = art(1, 1, 1.6), s = shape(tall(SENT)), root = new THREE.Group();
      x.fillStyle = BLUE;
      x.fillRect(0, 0, WIDTH, ROOM);
      fit(x, words);
      const body = new THREE.Mesh(slab(s), new THREE.MeshStandardMaterial({ color: BLUE, roughness: 0.6 }));
      const face = new THREE.Mesh(front(s, tall(SENT), 1, tall(SENT) / ROOM), new THREE.MeshStandardMaterial({ map: texture(sheet), roughness: 0.75 }));
      face.material.map.wrapT = THREE.RepeatWrapping;
      body.castShadow = body.receiveShadow = face.receiveShadow = true;
      root.matrixAutoUpdate = false;
      const back = face.clone();
      back.applyMatrix4(BACK);
      scene.add(root.add(body, face, back));
      cards.push({ root });
      playing.push({ segment: i + 1, since: now, hop: now + 0.45 });
    },
    // x and y run from 0 to 1 across the canvas
    point(x, y) { pointer = [x * 2 - 1, 1 - y * 2]; },
    leave() { pointer = null; over = false; },
    poke() { if (over && penguin.hop < 0) penguin.hop = 0; },
    // Returns how far the fall has got in seconds, and whether anything is moving or can be clicked.
    draw(now, dt) {
      let time = Infinity;
      for (const part of playing) {
        const frame = (now - part.since) * FPS;
        show(part.segment, frame);
        if (part.hop && now > part.hop) { part.hop = 0; if (penguin.hop < 0) penguin.hop = 0; }
        if (part.segment) continue;
        time = frame / FPS;
        penguin.root.position.y = rise(frame);
        if (time >= POP && !popped) { popped = true; penguin.flap = 1; }
      }
      const busy = playing.length > 0 || penguin.hop >= 0;
      playing = playing.filter(part => (now - part.since) * FPS < Math.max(...[...tracks[part.segment].values()].map(t => t.start + t.count), part.segment ? 0 : last));
      let turn = 0;
      over = false;
      if (pointer && (popped || !playing.length)) {
        ray.setFromCamera(ndc.fromArray(pointer), camera);
        ball.center.copy(penguin.root.position).y += SIZE * 9;
        ball.radius = SIZE * 7;
        over = ray.ray.intersectsSphere(ball);
        ray.ray.closestPointToPoint(ball.center, look).sub(ball.center);
        if (look.length() < 2.4) turn = THREE.MathUtils.clamp(look.x * 0.9 - penguin.root.rotation.y, -1.1, 1.1);
      }
      penguin.update(now, dt, 0, turn);
      renderer.shadowMap.needsUpdate = busy || stale;
      stale = false;
      renderer.render(scene, camera);
      return { time, busy, over };
    },
  };
}
