// Drafting on the mat: thin chalk lines, in desk units. The desk draws itself with the pens below.
import * as THREE from 'three';
import { outline } from './iphone.js';

const FONT = '500 100px "Radio Canada Big", system-ui, sans-serif';
const CENTRE_LINE = [0.016, 0.006, 0.003, 0.006];
const PENGUIN = [
  '....kkkkkk....', '...kkkkkkkk...', '..kkwwkkwwkk..', '..kwwwwwwwwk..', '..kwxwwwwxwk..', '..kwwwooowwk..', '..kwwwwowwwk..',
  '.kkkwwwwwwkkk.', 'kkkwwwwwwwwkkk', 'kkkwwwwwwwwkkk', 'kk.kwwwwwwk.kk', '...kwwwwwwk...', '...kkwwwwkk...', '...ooo..ooo...',
];

// area: [left, top, right, bottom] on the desk. detail: pixels per desk unit
export function blueprint(area, detail, draw, makeTexture) {
  const [left, top, right, bottom] = area;
  const canvas = document.createElement('canvas');
  canvas.width = (right - left) * detail;
  canvas.height = (bottom - top) * detail;
  const x = canvas.getContext('2d');
  x.scale(detail, detail);
  x.translate(-left, -top);
  x.lineCap = x.lineJoin = 'round';
  draw(pens(x));
  const sheet = new THREE.Mesh(
    new THREE.PlaneGeometry(right - left, bottom - top).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: makeTexture(canvas), transparent: true, depthWrite: false, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1 }),
  );
  sheet.position.set((left + right) / 2, 0.0005, (top + bottom) / 2);
  sheet.receiveShadow = true;
  return sheet;
}

function pens(x) {
  const pen = (width, strength, dash = []) => {
    x.lineWidth = width * 1.25;
    x.strokeStyle = x.fillStyle = `rgba(226, 236, 255, ${Math.min(1, strength * 1.12)})`;
    x.setLineDash(dash);
  };
  const bold = () => pen(0.0024, 0.9), fine = () => pen(0.0014, 0.7), faint = () => pen(0.0011, 0.5, CENTRE_LINE);

  const path = (points, close) => {
    x.beginPath();
    for (const [a, b] of points) x.lineTo(a, b);
    if (close) x.closePath();
    x.stroke();
  };
  const line = (...points) => path(points);
  const rect = (a, b, w, h, r = 0) => { x.beginPath(); x.roundRect(a, b, w, h, r); x.stroke(); };
  const circle = (a, b, r, from = 0, to = Math.PI * 2) => { x.beginPath(); x.arc(a, b, r, from, to); x.stroke(); };
  const text = (words, a, b, size = 0.03, align = 'center', turn = 0) => {
    x.save();
    x.translate(a, b);
    x.rotate(turn);
    x.scale(size / 100, size / 100); // browsers won't draw type this small directly
    x.font = FONT;
    x.textAlign = align;
    x.textBaseline = 'middle';
    x.fillStyle = 'rgba(236, 243, 255, .95)';
    x.fillText(words, 0, 0);
    x.restore();
  };
  const tip = (a, b, angle, size = 0.012) => {
    x.beginPath();
    x.moveTo(a, b);
    for (const side of [-0.35, 0.35]) x.lineTo(a - Math.cos(angle + side) * size, b - Math.sin(angle + side) * size);
    x.closePath();
    x.fill();
  };
  const arrow = (...points) => {
    path(points);
    const [from, to] = points.slice(-2);
    tip(...to, Math.atan2(to[1] - from[1], to[0] - from[0]));
  };
  const crossed = (a, b, w, h, r = 0.004) => {
    rect(a, b, w, h, r);
    line([a, b], [a + w, b + h]);
    line([a + w, b], [a, b + h]);
  };

  // A measurement between two points, drawn to one side of them
  const dimension = (from, to, offset, words, size = 0.028) => {
    fine();
    const dx = to[0] - from[0], dy = to[1] - from[1], length = Math.hypot(dx, dy);
    const u = [dx / length, dy / length], n = [-u[1], u[0]], over = Math.sign(offset) * 0.01;
    const along = (p, d) => [p[0] + n[0] * d, p[1] + n[1] * d];
    const p = along(from, offset), q = along(to, offset), middle = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    for (const end of [from, to]) line(along(end, over), along(end, offset + over));
    x.font = FONT;
    const gap = x.measureText(words).width * size / 200 + 0.012, fits = length > gap * 2 + 0.03;
    if (fits) {
      line(p, [middle[0] - u[0] * gap, middle[1] - u[1] * gap]);
      line([middle[0] + u[0] * gap, middle[1] + u[1] * gap], q);
    } else line(p, q);
    const angle = Math.atan2(dy, dx);
    tip(...p, angle + Math.PI);
    tip(...q, angle);
    text(words, ...along(middle, fits ? 0 : Math.sign(offset) * size * 0.8), size, 'center', angle);
  };

  // The same, along one edge of a card, to say what it's for. card: [x, z, width, height, yaw]
  const edge = ([cx, cy, w, h, yaw], side, words, size) => {
    const corner = (i, j) => {
      const a = i * w / 2, b = j * h / 2;
      return [cx + a * Math.cos(yaw) + b * Math.sin(yaw), cy - a * Math.sin(yaw) + b * Math.cos(yaw)];
    };
    const [from, to] = { top: [corner(-1, -1), corner(1, -1)], right: [corner(1, -1), corner(1, 1)], left: [corner(-1, 1), corner(-1, -1)] }[side];
    dimension(from, to, -0.04, words, size);
  };
  const guides = (from, to, rows) => {
    for (const y of rows) {
      pen(0.0012, 0.5, [0.016, 0.008]);
      line([from, y], [to, y]);
      pen(0.0012, 0.55);
      for (const end of [from, to]) line([end - 0.012, y - 0.006], [end + 0.012, y + 0.006]);
    }
  };

  // iPhone 17 views. s: desk units per millimetre
  const shape = (cx, cy, s, w, h, k) => path(outline(w, h, k).map(p => [cx + p.x * s, cy - p.y * s]), true);
  const phoneFront = (cx, cy, s) => {
    bold();
    shape(cx, cy, s, 71.45, 149.61, 1);
    fine();
    shape(cx, cy, s, 69.45, 147.61, 0.948);
    shape(cx, cy, s, 66.57, 144.79, 0.816);
    rect(cx - 10.37 * s, cy - 70.05 * s, 20.74 * s, 6.07 * s, 3.03 * s);
    for (const [side, centre, length] of [[-1, 34.08, 6.9], [-1, 48.23, 11.2], [-1, 62.43, 11.2], [1, 55.32, 17.7]]) {
      rect(cx + (side > 0 ? 35.7 : -36.9) * s, cy + (centre - length / 2 - 74.8) * s, 1.2 * s, length * s);
    }
    faint();
    line([cx, cy - 84 * s], [cx, cy + 84 * s]);
    line([cx - 45 * s, cy], [cx + 45 * s, cy]);
  };
  const phoneSide = (cx, cy, s) => {
    bold();
    rect(cx - 3.97 * s, cy - 74.8 * s, 7.95 * s, 149.61 * s, 3.4 * s);
    fine();
    for (const [centre, length] of [[34.08, 6.9], [48.23, 11.2], [62.43, 11.2]]) rect(cx - 1.33 * s, cy + (centre - length / 2 - 74.8) * s, 2.66 * s, length * s, 1.3 * s);
  };
  const penguin = (left, top, s) => {
    const cell = (i, j) => { const c = PENGUIN[j]?.[i]; return c === '.' ? undefined : c; };
    for (let j = 0; j < 14; j++) for (let i = 0; i < 14; i++) {
      const c = cell(i, j);
      if (!c) continue;
      const a = left + i * s, b = top + j * s;
      pen(0.0012, 0.55);
      rect(a, b, s, s);
      if (c !== 'w') line([a, b + s], [a + s, b]);
      if (c === 'o') line([a, b], [a + s, b + s]);
      if (c === 'x') x.fillRect(a, b, s, s);
      bold();
      if (!cell(i - 1, j)) line([a, b], [a, b + s]);
      if (!cell(i + 1, j)) line([a + s, b], [a + s, b + s]);
      if (!cell(i, j - 1)) line([a, b], [a + s, b]);
      if (!cell(i, j + 1)) line([a, b + s], [a + s, b + s]);
    }
  };

  const chart = (a, b, w) => {
    const h = w * 0.5, values = [0.35, 0.5, 0.42, 0.62, 0.55, 0.8, 0.7];
    bold();
    arrow([a, b + h], [a, b]);
    arrow([a, b + h], [a + w, b + h]);
    pen(0.0011, 0.5, [0.008, 0.006]);
    for (let i = 1; i < 4; i++) line([a, b + h - h * i / 4], [a + w, b + h - h * i / 4]);
    fine();
    values.forEach((v, i) => rect(a + w * (0.06 + i * 0.125), b + h - h * v, w * 0.08, h * v));
    bold();
    path(values.map((v, i) => [a + w * (0.1 + i * 0.125), b + h - h * (v + 0.08)]));
  };
  // One video, one caption, three places to go
  const flow = (a, b, s) => {
    const at = (p, q) => [a + p * s, b + q * s];
    bold();
    crossed(...at(0, 0), 0.09 * s, 0.15 * s, 0.008);
    text('video', ...at(0.045, 0.18), 0.034 * s);
    arrow(at(0.105, 0.075), at(0.17, 0.075));
    rect(...at(0.185, 0.02), 0.15 * s, 0.11 * s, 0.006);
    fine();
    for (let i = 0; i < 3; i++) line(at(0.2, 0.05 + i * 0.025), at(0.31 - i * 0.03, 0.05 + i * 0.025));
    text('caption', ...at(0.26, 0.18), 0.034 * s);
    bold();
    for (const y of [-0.07, 0.075, 0.22]) arrow(at(0.35, 0.075), at(0.4, 0.075), at(0.4, y), at(0.45, y));
    rect(...at(0.462, -0.103), 0.094 * s, 0.066 * s, 0.018 * s);
    x.beginPath();
    x.moveTo(...at(0.498, -0.087));
    x.lineTo(...at(0.498, -0.053));
    x.lineTo(...at(0.527, -0.07));
    x.fill();
    rect(...at(0.468, 0.038), 0.074 * s, 0.074 * s, 0.02 * s);
    circle(...at(0.505, 0.075), 0.018 * s);
    circle(...at(0.525, 0.055), 0.003 * s);
    circle(...at(0.505, 0.22), 0.038 * s);
    text('f', ...at(0.506, 0.222), 0.066 * s);
  };

  return { dimension, edge, guides, phoneFront, phoneSide, penguin, chart, flow };
}
