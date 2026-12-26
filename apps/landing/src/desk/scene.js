// The desk at the top of the homepage, in 3D.
// Units are roughly half metres. The desk top is y = 0 and the camera looks towards -z.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { blueprint } from './blueprint.js';
import { makeIphone, W as PHONE_W, H as PHONE_H } from './iphone.js';
import { makePenguin } from './penguin.js';
import { drawScreen } from './screens.js';

const BLUE = '#2a5cf0', YELLOW = '#ffcf3f';
const SANS = '"Radio Canada Big", system-ui, sans-serif';

const PHONES = {
  youtube: { clip: 'clip-dyno', name: 'Crux Lab', colour: '#e8593c', frame: '#b9c8ab', back: '#bfcdb0' },
  instagram: { clip: 'clip-rally', name: 'Paddle IQ', title: 'Legal or fault?', colour: '#5b8c1f', frame: '#d8cfe6', back: '#dccfeb' },
  facebook: { clip: 'clip-bathang', name: 'Crux Lab', title: 'That’s a bat hang', colour: '#e8593c', frame: '#2b2c30', back: '#1f2023' },
};

// The opening is fitted to the width of the page and hangs from its top edge, so it lines up with the still picture
// shown while this loads. size is the frame the camera is set up for, and everything after fov is in its pixels: where
// the sheet of paper starts, how round its corners are, and where the penguin that hops onto it touches down.
const OPENING = {
  wide: { size: [1440, 1040], eye: [0, 1.93, 1.84], target: [0, 0, -0.1], fov: 30, edge: 1036, corner: 40, hops: [[585, 965], [735, 1085], [850, 1140]] },
  tall: { size: [430, 760], eye: [0.24, 2, 1.92], target: [0.24, 0, -0.08], fov: 30.7, edge: 732, corner: 31, hops: [[42, 708], [138, 761], [234, 785], [331, 796]] },
};

// Where things lie: [x, z, width, height, yaw]
const CARDS = {
  calendar: [-0.42, 0.06, 0.62, 0.363, 0.05],
  comments: [0.69, 0, 0.5, 0.39, -0.06],
  views: [0.28, 0.5, 0.56, 0.273, 0.03],
};

// Daily views by brand, in thousands, read off the dashboard's own chart: [Crux Lab, Paddle IQ]
const VIEWS = [
  [9.3, 6.3], [8.6, 6.2], [6.4, 7.3], [8.3, 6], [8.4, 5.7], [7.3, 7.3], [7.8, 7.6], [6.1, 8.4], [6.8, 7.8], [8, 5.8],
  [8.4, 6.7], [7.7, 6.8], [10.3, 5.7], [7.9, 5.8], [6.5, 7.5], [9.2, 6.7], [7.7, 7.4], [6.4, 7.4], [10.1, 6], [8.4, 7.4],
  [8.9, 7.4], [10.3, 8.2], [11.6, 7.5], [8.7, 6.4], [8.2, 5.7], [10.2, 7], [8.3, 9.3], [10.8, 7.6], [8, 9.3], [9.6, 9.1],
];

// Clear floor the wandering penguin can cross, and which spots it can walk between in a straight line
const SPOTS = [[-0.74, 0.42], [-0.42, 0.36], [-0.08, 0.33], [0.16, 0.275], [0.45, 0.28], [-0.5, 0.52]];
const PATHS = [[1, 5], [0, 2, 5], [1, 3], [2, 4], [3], [0, 1]];

// How close the pointer has to come before a penguin turns to look at it, about two penguins away
const NOTICE = 0.3;

const { clamp } = THREE.MathUtils;
const shortest = angle => Math.atan2(Math.sin(angle), Math.cos(angle));

const image = src => new Promise((resolve, reject) => {
  const i = new Image();
  i.onload = () => resolve(i);
  i.onerror = reject;
  i.src = src;
});

function canvas(w, h, scale) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * scale);
  c.height = Math.ceil(h * scale);
  const x = c.getContext('2d');
  x.scale(scale, scale);
  return [c, x];
}

// detail: how finely the drawings are printed, from 0 to 1
export async function createDesk(target, { detail = 1 } = {}) {
  const names = ['card-calendar', 'card-comments', 'card-views', ...Object.values(PHONES).map(p => p.clip)];
  const [images] = await Promise.all([
    Promise.all(names.map(n => image(`/home/${n}.webp`))),
    document.fonts.load('200px "Gochi Hand"'), document.fonts.load('600 40px "Radio Canada Big"'),
  ]);
  const art = Object.fromEntries(names.map((n, i) => [n, images[i]]));

  const renderer = new THREE.WebGLRenderer({ canvas: target, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#2458ee');
  const room = new THREE.PMREMGenerator(renderer);
  scene.environment = room.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.3;
  room.dispose();
  scene.add(new THREE.HemisphereLight('#dfe7ff', '#e9eefc', 0.85));
  const sun = new THREE.DirectionalLight('#fff3e2', 3.5);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(2048);
  sun.shadow.radius = 2.5;
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.0012;
  Object.assign(sun.shadow.camera, { left: -1.35, right: 1.35, top: 1.35, bottom: -1.35, near: 0.1, far: 9 });
  scene.add(sun, sun.target);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 30);

  const texture = source => {
    const t = new THREE.Texture(source);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    t.needsUpdate = true;
    return t;
  };
  const standard = (color, roughness = 0.6) => new THREE.MeshStandardMaterial({ color, roughness });
  const solid = m => { m.castShadow = m.receiveShadow = true; return m; };
  const rounded = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 3, r);
  const put = (object, x, z, yaw = 0) => { object.position.set(x, object.position.y, z); object.rotation.y = yaw; return object; };

  // Blueprint paper
  {
    const [c, x] = canvas(512, 512, 1);
    x.fillStyle = BLUE;
    x.fillRect(0, 0, 512, 512);
    const rule = (at, width, strength) => {
      x.fillStyle = `rgba(160, 186, 255, ${strength})`;
      x.fillRect(at, 0, width, 512);
      x.fillRect(0, at, 512, width);
    };
    for (let i = 1; i < 5; i++) rule(i * 102.4, 2.4, 0.2);
    rule(0, 4.5, 0.42);
    const map = texture(c);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.setScalar(12 / 0.2);
    const mat = new THREE.Mesh(new THREE.PlaneGeometry(12, 12).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map, roughness: 0.92 }));
    mat.receiveShadow = true;
    scene.add(mat);
  }

  // The page under the desk is a sheet of paper lying on it. This is its top, in the page's own white so the two meet
  // without a seam. The second layer only holds the shadows.
  const paper = new THREE.Mesh(undefined, new THREE.MeshBasicMaterial({ color: '#fff', toneMapped: false }));
  const shade = new THREE.Mesh(undefined, new THREE.ShadowMaterial({ color: '#16225e', opacity: 0.26, toneMapped: false }));
  shade.position.y = 0.0002;
  shade.receiveShadow = true;
  scene.add(paper, shade);

  // App screens printed on thick cards
  const viewsArt = (() => {
    // The chart's own bars come off, because real ones stand there.
    const [c, x] = canvas(1968, 960, 1);
    x.drawImage(art['card-views'], 0, 0, 1968, 960);
    x.fillStyle = '#fff';
    x.fillRect(747, 255, 1138, 403);
    x.strokeStyle = '#dfe3ea';
    x.lineWidth = 2;
    x.setLineDash([7, 7]);
    for (const y of [262, 359, 458, 556, 654]) { x.beginPath(); x.moveTo(750, y); x.lineTo(1870, y); x.stroke(); }
    return c;
  })();
  const makeCard = (source, [x, z, width, , yaw]) => {
    const height = width * source.height / source.width, thick = 0.014, r = 0.014, a = width / 2, b = height / 2;
    const s = new THREE.Shape();
    s.moveTo(r - a, -b).lineTo(a - r, -b).absarc(a - r, r - b, r, -Math.PI / 2, 0).lineTo(a, b - r).absarc(a - r, b - r, r, 0, Math.PI / 2)
      .lineTo(r - a, b).absarc(r - a, b - r, r, Math.PI / 2, Math.PI).lineTo(-a, r - b).absarc(r - a, r - b, r, Math.PI, Math.PI * 1.5);
    const slab = new THREE.ExtrudeGeometry(s, { depth: thick - 0.004, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 2 }).translate(0, 0, 0.002).rotateX(-Math.PI / 2);
    const face = new THREE.ShapeGeometry(s);
    const p = face.attributes.position;
    for (let i = 0; i < p.count; i++) face.attributes.uv.setXY(i, p.getX(i) / width + 0.5, p.getY(i) / height + 0.5);
    face.rotateX(-Math.PI / 2).translate(0, thick + 0.0006, 0);
    const paper = standard('#f7f8fc', 0.8), print = new THREE.MeshStandardMaterial({ map: texture(source), roughness: 0.85 });
    // Lean towards the larger copies of the screenshot. The usual choice blurs small text.
    print.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', 'diffuseColor *= texture2D( map, vMapUv, -0.8 );');
    };
    const g = new THREE.Group(), top = new THREE.Mesh(face, print);
    top.receiveShadow = true;
    g.add(solid(new THREE.Mesh(slab, paper)), top);
    return put(g, x, z, yaw);
  };

  // The views chart as real bars. They jump as the pointer passes over them.
  const barShape = rounded(0.0074, 1, 0.0105, 0.001).translate(0, 0.5, 0);
  const brandColours = ['#5753dc', '#e4608f'].map(c => standard(c, 0.45));
  const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), size = new THREE.Vector3(1, 1, 1), upright = new THREE.Quaternion(), local = new THREE.Vector3();
  const makeBars = (card, scale) => {
    const layers = brandColours.map(m => solid(new THREE.InstancedMesh(barShape, m, VIEWS.length)));
    for (const l of layers) l.frustumCulled = false;
    card.add(...layers);
    const place = i => 0.0001 + (766 + i * 37.41) / 1968 * 0.56 - 0.28, z = 0.0472;
    const springs = VIEWS.map(() => ({ y: 0, v: 0 }));
    let last = -1;
    return {
      update(dt, ray) {
        let over = -1;
        if (ray) {
          // Look for the bars on the upright plane they stand in.
          const o = card.worldToLocal(position.copy(ray.origin)), d = local.copy(ray.direction).transformDirection(matrix.copy(card.matrixWorld).invert());
          const t = (z - o.z) / d.z, y = o.y + d.y * t, i = Math.round((o.x + d.x * t - place(0)) / (place(1) - place(0)));
          if (y > 0 && y < 20 * scale + 0.03 && i >= 0 && i < VIEWS.length) over = i;
        }
        if (over >= 0 && over !== last) springs.forEach((s, i) => { s.v += 0.8 * Math.exp(-((i - over) ** 2) / 2.2); });
        last = over;
        springs.forEach((s, i) => {
          s.v -= (s.y * 210 + s.v * 9) * dt;
          s.y += s.v * dt;
          if (s.y < 0) { s.y = 0; s.v *= -0.35; }
          const [lower, upper] = VIEWS[i], x = place(i);
          layers[0].setMatrixAt(i, matrix.compose(position.set(x, 0.0148 + s.y, z), upright, size.set(1, lower * scale, 1)));
          layers[1].setMatrixAt(i, matrix.compose(position.set(x, 0.0156 + s.y * 1.7 + lower * scale, z), upright, size.set(1, upper * scale, 1)));
        });
        for (const l of layers) l.instanceMatrix.needsUpdate = true;
        return over >= 0;
      },
    };
  };

  // iPhones lying on the desk, each running a different app and video. Click one to pause it.
  const screens = Object.fromEntries(Object.entries(PHONES).map(([app, p]) => [app, {
    video: new THREE.MeshBasicMaterial({ map: texture(art[p.clip]), toneMapped: false }),
    controls: new THREE.MeshBasicMaterial({ map: texture(drawScreen(app, p)), transparent: true, toneMapped: false }),
  }]));
  const badgeDisc = new THREE.CircleGeometry(10, 48), badgeArrow = new THREE.ShapeGeometry(new THREE.Shape().moveTo(-3.2, 5).lineTo(-3.2, -5).lineTo(5.2, 0));
  const badgeShade = new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.55, depthWrite: false }), badgeWhite = new THREE.MeshBasicMaterial({ color: '#fff', toneMapped: false });
  const makePhone = (app, width, x, z, yaw = 0) => {
    const scale = width / PHONE_W, { video, controls } = screens[app];
    const model = makeIphone({ ...PHONES[app], video, controls });
    // The play button shown while paused, in the middle of the video
    const badge = new THREE.Group(), arrow = new THREE.Mesh(badgeArrow, badgeWhite);
    arrow.position.z = 0.1;
    badge.add(new THREE.Mesh(badgeDisc, badgeShade), arrow);
    badge.position.set(0, 13.2, 4.3);
    badge.renderOrder = 2;
    badge.visible = false;
    screens[app].badge = badge;
    model.add(badge);
    model.scale.setScalar(scale);
    model.rotation.x = -Math.PI / 2;
    model.position.y = 3.975 * scale + 0.001;
    return { app, root: put(new THREE.Group().add(model), x, z, yaw), half: [width / 2, PHONE_H * scale / 2] };
  };

  // Drafting tools
  const makePencil = () => {
    const g = new THREE.Group();
    const part = (geometry, color, y, roughness) => {
      const m = solid(new THREE.Mesh(geometry, standard(color, roughness)));
      m.position.y = y;
      g.add(m);
    };
    part(new THREE.CylinderGeometry(0.0065, 0.0065, 0.26, 6), '#f2c14e', 0, 0.5);
    part(new THREE.CylinderGeometry(0.0065, 0.0016, 0.024, 12), '#efd9b4', -0.142, 0.8);
    part(new THREE.ConeGeometry(0.0016, 0.006, 10).rotateX(Math.PI), '#20242e', -0.157);
    part(new THREE.CylinderGeometry(0.0068, 0.0068, 0.014, 16), '#c9ccd4', 0.137, 0.35);
    part(new THREE.CylinderGeometry(0.0064, 0.0064, 0.014, 16), '#ff8f9c', 0.151, 0.8);
    g.rotation.z = Math.PI / 2;
    g.position.y = 0.0065;
    return new THREE.Group().add(g);
  };
  const makeRuler = () => {
    const long = 0.5, [c, x] = canvas(long * 1000, 46, 4);
    x.fillStyle = '#eef1f6';
    x.fillRect(0, 0, long * 1000, 46);
    x.fillStyle = '#27304a';
    x.font = `600 9px ${SANS}`;
    x.textAlign = 'center';
    for (let i = 1; i < long * 200; i++) {
      x.fillRect(i * 5 - 0.4, 0, 0.8, i % 10 ? i % 5 ? 6 : 11 : 15);
      if (i % 10 === 0) x.fillText(i / 10, i * 5, 24);
    }
    const face = new THREE.Mesh(new THREE.PlaneGeometry(long - 0.002, 0.044).rotateX(-Math.PI / 2).translate(0, 0.0043, 0), new THREE.MeshStandardMaterial({ map: texture(c), roughness: 0.4 }));
    face.receiveShadow = true;
    return new THREE.Group().add(solid(new THREE.Mesh(rounded(long, 0.004, 0.046, 0.0015).translate(0, 0.002, 0), standard('#e6e9ef', 0.35))), face);
  };
  const makeSquare = s => {
    const shape = new THREE.Shape().moveTo(0, 0).lineTo(s, 0).lineTo(0, s * 1.1);
    shape.holes.push(new THREE.Path().moveTo(s * 0.16, s * 0.16).lineTo(s * 0.16, s * 0.66).lineTo(s * 0.6, s * 0.16));
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.004, bevelSize: 0.001, bevelThickness: 0.001, bevelSegments: 2 }).rotateX(-Math.PI / 2).translate(0, 0.001, 0);
    return new THREE.Group().add(solid(new THREE.Mesh(g, standard(YELLOW, 0.25))));
  };

  const penguinAt = (s, x, z, yaw) => { const p = makePenguin(s); put(p.root, x, z, yaw); return p; };
  const views = makeCard(viewsArt, CARDS.views), walker = penguinAt(0.0105, ...SPOTS[0], 0.4), jumper = penguinAt(0.0095, 0, 0, 0.3);
  const ruler = put(makeRuler(), -0.309, 0.739, 0.07), pencil = put(makePencil(), 0.641, 0.681, 1);
  const chalk = new THREE.Group();
  const stick = solid(new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0082, 0.085, 24), standard('#ffffff', 0.95)));
  // Construction lines the words sit on
  const guides = blueprint([-0.9, -1.24, 0.9, -0.4], 1150 * detail, d => d.guides(-0.84, 0.84, [-1.213, -0.902, -0.733, -0.524]), texture);
  // What each thing on the desk is for, written along its edge. A phone only sees the near side of the outer two.
  const labels = {
    wide: blueprint([-0.85, -0.35, 1.05, 0.75], 1500 * detail, d => {
      d.edge(CARDS.calendar, 'top', 'Schedule videos', 0.032);
      d.edge(CARDS.comments, 'top', 'Reply to comments', 0.032);
      d.edge(CARDS.views, 'top', 'Track your views', 0.032);
    }, texture),
    tall: blueprint([-0.25, -0.35, 0.75, 0.75], 2200 * detail, d => {
      d.edge(CARDS.calendar, 'right', 'Schedule videos', 0.03);
      d.edge(CARDS.comments, 'left', 'Reply to comments', 0.03);
      d.edge(CARDS.views, 'top', 'Track your views', 0.034);
    }, texture),
  };
  let frame;

  const onDesk = (x, y) => {
    const p = new THREE.Vector3(x / frame.size[0] * 2 - 1, 1 - y / frame.size[1] * 2, 0.5).unproject(camera).sub(camera.position);
    return camera.position.clone().addScaledVector(p, -camera.position.y / p.y);
  };
  const layPaper = () => {
    const { size: [w], edge, corner } = frame;
    const start = onDesk(0, edge), width = onDesk(w, edge).x - start.x, r = width * corner / w;
    const s = new THREE.Shape().moveTo(0, -3).lineTo(0, -r).absarc(r, -r, r, Math.PI, Math.PI / 2, true)
      .lineTo(width - r, 0).absarc(width - r, -r, r, Math.PI / 2, 0, true).lineTo(width, -3);
    paper.geometry.dispose();
    paper.geometry = shade.geometry = new THREE.ShapeGeometry(s, 24).rotateX(-Math.PI / 2).translate(start.x, 0.0012, start.z);
  };
  const write = () => {
    const tall = frame === OPENING.tall;
    const w = tall ? 430 : 1360, type = tall ? 76 : 188, line = tall ? 66 : 164, h = line * 2 + 40, middle = tall ? [215, 180] : [720, 230];
    const [c, x] = canvas(w, h, tall ? 3 : 2);
    x.font = `${type}px "Gochi Hand"`;
    x.fillStyle = '#fff';
    x.textAlign = 'center';
    ['Automate', 'your socials'].forEach((words, i) => x.fillText(words, w / 2, line * (i + 0.82)));
    // Knock out specks so it looks dragged across the paper.
    x.globalCompositeOperation = 'destination-out';
    let seed = 7;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let i = 0; i < w * h / 9; i++) {
      x.globalAlpha = 0.05 + random() * 0.3;
      const r = (0.4 + random() * 1.1) * (tall ? 0.5 : 1);
      x.fillRect(random() * w, random() * h, r * (1 + random() * 2), r);
    }
    const p = onDesk(...middle);
    const across = Math.abs(onDesk(middle[0] + 1, middle[1]).x - p.x), down = Math.abs(onDesk(middle[0], middle[1] + 1).z - p.z) * 0.86;
    const words = new THREE.Mesh(
      new THREE.PlaneGeometry(w * across, h * down).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: texture(c), emissive: '#ffffff', emissiveIntensity: 0.12, transparent: true, depthWrite: false, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2 }),
    );
    words.position.set(p.x, 0.0008, p.z);
    words.renderOrder = 1;
    words.receiveShadow = true;
    for (const old of chalk.children) { old.material.map.dispose(); old.material.dispose(); old.geometry.dispose(); }
    chalk.clear().add(words);
    stick.visible = ruler.visible = pencil.visible = guides.visible = labels.wide.visible = !tall;
    labels.tall.visible = tall;
    stick.position.copy(onDesk(1240, 318)).setY(0.0082);
    stick.rotation.set(0, 0.62, Math.PI / 2, 'YXZ');
  };

  // The wanderer picks a neighbouring spot, walks there, has a look round, sometimes hops, and sets off again.
  let from = 0, to = 0, wait = 2.5;
  const wander = dt => {
    const body = walker.root;
    if (wait > 0) {
      wait -= dt;
      if (wait <= 0) {
        // On a phone only the middle of the desk is in view.
        const near = PATHS[to].filter(i => frame !== OPENING.tall || (i > 1 && i < 5));
        const next = near.filter(i => i !== from);
        const options = next.length ? next : near;
        from = to;
        to = options[Math.floor(Math.random() * options.length)];
      }
      const front = shortest(0.15 - body.rotation.y);
      body.rotation.y += front * Math.min(1, dt * 2.5);
      return 0;
    }
    const dx = SPOTS[to][0] - body.position.x, dz = SPOTS[to][1] - body.position.z, far = Math.hypot(dx, dz);
    if (far < 0.006) {
      wait = 1.2 + Math.random() * 2.5;
      if (Math.random() < 0.35 && walker.hop < 0) walker.hop = 0;
      return 0;
    }
    const turn = shortest(Math.atan2(dx, dz) - body.rotation.y);
    body.rotation.y += turn * Math.min(1, dt * 6);
    const pace = Math.min(far, dt * 0.13 * Math.max(0, Math.cos(turn)));
    body.position.x += dx / far * pace;
    body.position.z += dz / far * pace;
    return 1;
  };

  // Another waits at the edge of the desk until hop() sends it down onto the paper.
  let hops, landed = 0, sent = false, aloft = false, rest = 0;
  const travel = dt => {
    if (!sent) return;
    const body = jumper.root, here = hops[landed], next = hops[landed + 1];
    const facing = next ? Math.atan2(next.x - here.x, next.z - here.z) : -0.35;
    body.rotation.y += shortest(facing - body.rotation.y) * Math.min(1, dt * 9);
    if (!next) return;
    if (!aloft) {
      rest -= dt;
      if (rest > 0 || jumper.hop >= 0) return;
      jumper.hop = 0;
      aloft = true;
    }
    if (jumper.hop >= 0) return body.position.lerpVectors(here, next, Math.min(jumper.hop, 1));
    body.position.copy(next);
    landed++;
    aloft = false;
    rest = 0.12;
  };

  const drawings = blueprint([-1.4, -1.25, 1.4, 0.85], 1150 * detail, d => {
    d.phoneFront(-1.06, -0.76, 0.0027);
    d.dimension([-1.1565, -0.962], [-0.9635, -0.962], -0.05, '71.45');
    d.phoneSide(-0.885, -0.76, 0.0027);
    d.dimension([-0.896, -0.558], [-0.874, -0.558], 0.04, '7.95', 0.026);
    d.penguin(0.95, -1.12, 0.021);
    d.dimension([0.95, -1.12], [1.244, -1.12], -0.035, '14 blocks');
    d.flow(-0.62, 0.5, 0.62);
    d.chart(0.63, 0.34, 0.2);
  }, texture);
  const phones = [makePhone('facebook', 0.17, -0.84, 0.1, 0.1), makePhone('youtube', 0.15, 0.065, 0.03, 0.03), makePhone('instagram', 0.15, 0.258, 0.03, -0.03)];
  const penguins = [walker, penguinAt(0.0078, 0.6, 0.345, -0.3), penguinAt(0.0095, 0.93, -0.47, -0.45), jumper];
  const bars = makeBars(views, 0.0066);
  scene.add(
    drawings, labels.wide, labels.tall, guides, chalk, stick, views, makeCard(art['card-calendar'], CARDS.calendar), makeCard(art['card-comments'], CARDS.comments),
    ruler, pencil, put(makeSquare(0.15), -1.03, -0.3, 0.5),
    ...phones.map(p => p.root), ...penguins.map(p => p.root),
  );

  const aim = new THREE.Vector3();
  const place = (aspect, tall) => {
    const next = tall ? OPENING.tall : OPENING.wide, [w, h] = next.size;
    camera.position.fromArray(next.eye);
    camera.lookAt(aim.fromArray(next.target));
    camera.fov = next.fov;
    camera.aspect = w / h;
    camera.clearViewOffset();
    camera.updateMatrixWorld();
    if (next !== frame) {
      frame = next;
      from = to = tall ? 2 : 0;
      put(walker.root, ...SPOTS[to], 0.4);
      write();
      layPaper();
      hops = frame.hops.map(p => onDesk(...p));
      landed = sent ? hops.length - 1 : 0;
      aloft = false;
      jumper.root.position.copy(hops[landed]);
      sun.target.position.set(aim.x, 0, aim.z);
      sun.position.copy(sun.target.position).add(position.set(-2.2, 1.3, -1.15).normalize().multiplyScalar(4));
    }
    camera.setViewOffset(w, h, 0, 0, w, w / aspect);
  };

  let pointer = null, over = null, drawn = 0;
  const look = new THREE.Vector3();
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), eyeLevel = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.08), deskTop = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.016), sphere = new THREE.Sphere();
  const hits = (point, radius) => ray.ray.intersectsSphere(sphere.set(point, radius));
  const onPhone = p => {
    if (!ray.ray.intersectPlane(deskTop, position)) return false;
    const at = p.root.worldToLocal(position);
    return Math.abs(at.x) < p.half[0] && Math.abs(at.z) < p.half[1];
  };
  // Whatever playful thing is under the pointer
  const under = () => penguins.find(p => { const k = p.root.scale.y; return hits(position.copy(p.root.position).setY(k * 7), k * 7.5); })
    ?? phones.find(onPhone);

  return {
    // x and y run from 0 to 1 across the canvas
    point(x, y) { pointer = [x * 2 - 1, 1 - y * 2]; },
    leave() { pointer = over = null; },
    // Makes a clicked penguin hop. For a phone, returns which app it's running.
    poke() {
      if (over?.hop < 0) over.hop = 0;
      return over?.app;
    },
    // Sends the waiting penguin onto the paper.
    hop() { sent = true; },
    pause(app, paused) { screens[app].badge.visible = paused; },
    play(app, video) {
      const { video: screen } = screens[app];
      screen.map = new THREE.VideoTexture(video);
      screen.map.colorSpace = THREE.SRGBColorSpace;
      screen.needsUpdate = true;
    },
    resize(w, h, tall) {
      renderer.setSize(w, h, false);
      place(w / h, tall);
    },
    compile: () => renderer.compileAsync(scene, camera),
    // True if the pointer is over something that reacts.
    draw(time, dt) {
      if (pointer) {
        ray.setFromCamera(ndc.fromArray(pointer), camera);
        ray.ray.intersectPlane(eyeLevel, look);
        over = under() ?? null;
      }
      const walking = wander(dt);
      travel(dt);
      penguins.forEach((p, i) => {
        const moving = i ? 0 : walking, dx = look.x - p.root.position.x, dz = look.z - p.root.position.z;
        const noticed = pointer && !moving && Math.hypot(dx, dz) < NOTICE;
        p.update(time, dt, moving, clamp(noticed ? shortest(Math.atan2(dx, dz) - p.root.rotation.y) : 0, -1.1, 1.1));
      });
      const touching = bars.update(dt, pointer && ray.ray);
      // Every other frame is plenty for shadows, and halves what they cost.
      renderer.shadowMap.needsUpdate = drawn++ % 2 === 0;
      renderer.render(scene, camera);
      return !!over || touching;
    },
  };
}
