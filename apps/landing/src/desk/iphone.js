// An iPhone 17 built from Apple's dimensional drawing. Every number is in millimetres:
// developer.apple.com/download/files/accessories/dimensional-drawings/iphone-17.pdf
// The model stands upright facing +z, centred on its own middle.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const W = 71.45, H = 149.61;
const HALF = 3.975; // half the 7.95 thickness

// All four corners: (from the side, from the top). A continuous curve, not a circular radius.
const CORNER = [[0, 19.23], [0.02, 14.53], [0.48, 9.87], [2.26, 5.56], [5.56, 2.26], [9.87, 0.48], [14.53, 0.02], [19.23, 0]];
// How the metal rolls over into the glass: (from the middle, inset from the side)
const EDGE = [[3.93, 1.27], [3.78, 0.7], [3.39, 0.27], [2.85, 0.05], [2.27, 0]];

export function outline(w, h, k = 1, steps = 5) {
  const c = CORNER.map(([x, y]) => new THREE.Vector2(x * k, y * k));
  const curve = new THREE.SplineCurve(c).getPoints((CORNER.length - 1) * steps);
  const back = [...curve].reverse();
  const x = w / 2, y = h / 2;
  return [
    ...curve.map(p => new THREE.Vector2(p.x - x, y - p.y)),
    ...back.map(p => new THREE.Vector2(x - p.x, y - p.y)),
    ...curve.map(p => new THREE.Vector2(x - p.x, p.y - y)),
    ...back.map(p => new THREE.Vector2(p.x - x, p.y - y)),
  ];
}

function frameGeometry() {
  const rings = [...EDGE, ...EDGE.map(([z, inset]) => [-z, inset]).reverse()];
  const position = [], index = [];
  const n = outline(W, H).length;
  for (const [z, inset] of rings) {
    for (const p of outline(W - inset * 2, H - inset * 2, (19.23 - inset) / 19.23)) position.push(p.x, p.y, z);
  }
  for (let r = 0; r < rings.length - 1; r++) {
    for (let i = 0; i < n; i++) {
      const a = r * n + i, b = r * n + (i + 1) % n;
      index.push(a, b, a + n, b, b + n, a + n);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function face(w, h, k) {
  return new THREE.ShapeGeometry(new THREE.Shape(outline(w, h, k)));
}

// 9:16 video sits at the top of the taller screen, as it does in the YouTube, Instagram and Facebook apps.
function displayGeometry(video) {
  const w = 66.57, h = 144.79;
  const g = face(w, h, (10.27 * 1.528) / 19.23);
  const p = g.attributes.position, uv = g.attributes.uv;
  const tall = video ? w * 16 / 9 : h;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, 1 - (h / 2 - p.getY(i)) / tall);
  return g;
}

function pill(w, h, depth, bevel = 0) {
  const r = Math.min(w, h) / 2 - bevel, x = w / 2 - bevel, y = h / 2 - bevel;
  const s = new THREE.Shape();
  s.absarc(x - r, y - r, r, 0, Math.PI / 2);
  s.absarc(r - x, y - r, r, Math.PI / 2, Math.PI);
  s.absarc(r - x, r - y, r, Math.PI, Math.PI * 1.5);
  s.absarc(x - r, r - y, r, Math.PI * 1.5, Math.PI * 2);
  return new THREE.ExtrudeGeometry(s, { depth: depth - bevel, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 16 });
}

const disc = (r, depth) => new THREE.CylinderGeometry(r, r, depth, 40).rotateX(Math.PI / 2);

// Every part, merged by material so a phone costs a handful of draws instead of fifty.
function build() {
  const pieces = {};
  const add = (material, geometry, x = 0, y = 0, z = 0, turnX = 0, turnY = 0) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    if (material !== 'video' && material !== 'controls') g.deleteAttribute('uv');
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(turnX, turnY, 0)).setPosition(x, y, z));
    (pieces[material] ??= []).push(g);
  };
  const fromTop = mm => H / 2 - mm;

  add('metal', frameGeometry());

  // Front
  const glass = face(W - 2, H - 2, 18.23 / 19.23);
  add('black', glass, 0, 0, HALF - 0.02);
  add('video', displayGeometry(true), 0, 0, HALF + 0.03);
  add('controls', displayGeometry(false), 0, 0, HALF + 0.08);
  add('island', pill(20.74, 6.07, 0.02), 0, fromTop(7.79), HALF + 0.11);
  add('iris', disc(1.55, 0.02), 7.2, fromTop(7.79), HALF + 0.15);
  add('gloss', glass, 0, 0, HALF + 0.2);

  // Buttons: centre from the top, length, width, how far it stands out
  const key = (material, side, centre, length, width, out) =>
    add(material, pill(width, length, 1 + out, out > 0.1 ? 0.15 : 0), side * (W / 2 - 1), fromTop(centre), 0, 0, side * Math.PI / 2);
  key('metal', -1, 34.08, 6.9, 2.66, 0.45); // action
  key('metal', -1, 48.23, 11.2, 2.66, 0.45); // volume up
  key('metal', -1, 62.43, 11.2, 2.66, 0.45); // volume down
  key('metal', 1, 55.32, 17.7, 2.66, 0.45); // side
  key('dark', 1, 98.2, 17.1, 3.03, 0.03); // camera control, flush

  // Antenna lines, 15.5 mm from each corner
  for (const side of [-1, 1]) {
    for (const y of [16, H - 16]) add('dark', new THREE.BoxGeometry(0.1, 1, 5.2), side * W / 2, fromTop(y));
    for (const x of [16, W - 16]) add('dark', new THREE.BoxGeometry(1, 0.1, 5.2), x - W / 2, side * H / 2);
  }

  // Bottom edge: USB-C, two screws, then the microphone and speaker holes
  const under = (geometry, x) => add('hole', geometry, x - W / 2, -H / 2 + 0.98, 0, Math.PI / 2);
  under(pill(8.99, 3.14, 1), W / 2);
  for (const x of [28.8, 42.65]) under(disc(0.75, 2), x);
  for (const x of [19.71, 21.965, 24.22, 47.23, 49.485, 51.74, 53.995, 56.25]) under(disc(0.675, 2), x);

  // Back. The drawing measures from the corner beside the camera, which is on our right from the front.
  const behind = (material, geometry, x, y, z) => add(material, geometry, W / 2 - x, fromTop(y), -z, 0, Math.PI);
  behind('back', face(W - 2.54, H - 2.54, 17.96 / 19.23), W / 2, H / 2, HALF - 0.03);
  behind('back', pill(24.88, 42.28, 1.78, 0.7), 13.62, 22.48, HALF - 0.05);
  for (const y of [13.62, 31.34]) {
    behind('metal', disc(8, 1.7), 13.62, y, HALF + 2.55);
    behind('black', disc(7.1, 0.1), 13.62, y, HALF + 3.41);
    behind('lens', disc(4.4, 0.1), 13.62, y, HALF + 3.45);
    behind('iris', disc(2.3, 0.1), 13.62, y, HALF + 3.49);
  }
  behind('flash', disc(3.14, 0.4), 30.41, 22.48, HALF);
  behind('hole', disc(0.6, 0.4), 30.41, 31.34, HALF);

  return {
    geometries: Object.entries(pieces).map(([material, list]) => [material, mergeGeometries(list)]),
    materials: {
      black: new THREE.MeshStandardMaterial({ color: '#050506', roughness: 0.25 }),
      island: new THREE.MeshBasicMaterial({ color: '#000' }),
      lens: new THREE.MeshStandardMaterial({ color: '#0a0d18', roughness: 0.05, metalness: 0.6 }),
      iris: new THREE.MeshStandardMaterial({ color: '#1b2547', roughness: 0.1, metalness: 0.8 }),
      flash: new THREE.MeshStandardMaterial({ color: '#fff6dd', roughness: 0.3 }),
      hole: new THREE.MeshStandardMaterial({ color: '#111318', roughness: 0.6 }),
      // Black and additive, so all it ever adds to the screen is a reflection.
      gloss: new THREE.MeshStandardMaterial({ color: '#000', roughness: 0.12, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, envMapIntensity: 0.5 }),
    },
  };
}

let shared;
export function makeIphone({ frame, back, video, controls }) {
  shared ??= build();
  const materials = {
    ...shared.materials, video, controls,
    metal: new THREE.MeshStandardMaterial({ color: frame, metalness: 0.45, roughness: 0.35, envMapIntensity: 2 }),
    dark: new THREE.MeshStandardMaterial({ color: new THREE.Color(frame).multiplyScalar(0.55), roughness: 0.6 }),
    back: new THREE.MeshStandardMaterial({ color: back, roughness: 0.45 }),
  };
  const phone = new THREE.Group();
  for (const [name, geometry] of shared.geometries) {
    const m = new THREE.Mesh(geometry, materials[name]);
    m.castShadow = name === 'metal' || name === 'back';
    m.receiveShadow = name === 'metal';
    phone.add(m);
  }
  return phone;
}
