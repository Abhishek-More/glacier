// The line to get in: penguins waiting on the desk's blueprint paper, behind a spot drawn in chalk for you.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makePenguin } from '../desk/penguin.js';

const SIZE = 0.0105, CLIP = 0.576 / 1.024; // a block of a penguin. The shape of the clip on the phone
// The camera is set up for WIDE. The pictures show other parts of what's in front of it: [left, top, width, height]
const WIDE = [1400, 800], TOP = -30, PICTURE = [-600, TOP, 2600, 1300], TALL = [520, 48, 760, 640];
const WIDEST = 1440; // on pages wider than this the penguins stop growing. Also in home.css
const YOU = [-0.035, 0.05];

// x, z, which way they face and where they look, in radians from straight ahead. size: a block, so how tall they are.
// hop: seconds between jumps. on: whose head it stands on.
const LINE = [
  { x: 0.14, z: -0.11, yaw: -0.45, look: -0.5, size: 0.0112, peek: true },
  { x: 0.315, z: -0.26, yaw: -0.45, look: -0.1, size: 0.0094, hop: 1.5 },
  { x: 0.49, z: -0.41, yaw: -0.3, look: 0.45, size: 0.0082, phone: true },
  { x: 0.665, z: -0.56, yaw: -0.45, look: 0, size: 0.0133 },
  { x: 0.665, z: -0.56, yaw: -0.25, look: 0.2, size: 0.0056, on: 3, hop: 4.7 },
  { x: 0.84, z: -0.71, yaw: -0.45, look: 0.6, size: 0.0122 },
  { x: 1.015, z: -0.86, yaw: -0.45, look: -0.4, size: 0.0099 },
  { x: 1.19, z: -1.01, yaw: -0.45, look: 0.1, size: 0.0104, hop: 2.3 },
  { x: 1.365, z: -1.16, yaw: -0.45, look: -0.5, size: 0.0073 },
  { x: 0.47, z: 0.03, yaw: -1, look: 0, size: 0.0098, slide: true },
];
const SLIDE = 1.1, SLIDING = 1.5; // how far the last one slides in on its belly, and for how long

const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
const out = k => 1 - (1 - clamp(k, 0, 1)) ** 3;

export async function createLine(target) {
  await document.fonts.load('100px "Gochi Hand"');
  const renderer = new THREE.WebGLRenderer({ canvas: target, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#2458ee');
  const room = new THREE.PMREMGenerator(renderer);
  scene.environment = room.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.3;
  room.dispose();
  scene.add(new THREE.HemisphereLight('#dfe7ff', '#e9eefc', 0.85));
  const sun = new THREE.DirectionalLight('#fff3e2', 3.5);
  sun.position.set(-0.9, 2.3, 0.95);
  sun.target.position.set(0.4, 0, -0.55);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(2048);
  sun.shadow.radius = 2.5;
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.0012;
  Object.assign(sun.shadow.camera, { left: -1.4, right: 1.4, top: 1.4, bottom: -1.4, near: 0.1, far: 6 });
  scene.add(sun, sun.target);

  const camera = new THREE.PerspectiveCamera(28, WIDE[0] / WIDE[1], 0.05, 30);
  camera.position.set(-0.1, 0.6, 1.25);
  camera.lookAt(0.034, 0.04, -0.27);
  camera.updateMatrixWorld();

  const drawing = (w, h, draw) => {
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
    draw(c.getContext('2d'));
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  };
  const grid = drawing(512, 512, x => {
    x.fillStyle = '#1f4fe2'; // darker than the desk, so white text is easy to read on it
    x.fillRect(0, 0, 512, 512);
    const rule = (at, width, strength) => {
      x.fillStyle = `rgba(160, 186, 255, ${strength})`;
      x.fillRect(at, 0, width, 512);
      x.fillRect(0, at, 512, width);
    };
    for (let i = 1; i < 5; i++) rule(i * 102.4, 2.4, 0.2);
    rule(0, 4.5, 0.42);
  });
  grid.wrapS = grid.wrapT = THREE.RepeatWrapping;
  grid.repeat.setScalar(12 / 0.2);
  const mat = new THREE.Mesh(new THREE.PlaneGeometry(12, 12).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: grid, roughness: 0.92 }));
  mat.receiveShadow = true;
  scene.add(mat);

  // --- Everyone waiting
  const birds = LINE.map(plan => {
    const p = makePenguin(plan.size);
    p.root.position.set(plan.x, 0, plan.z);
    p.root.rotation.set(plan.slide ? Math.PI / 2 - 0.12 : 0, plan.yaw, 0, 'YXZ');
    p.look = plan.look;
    scene.add(p.root);
    return { ...plan, p, next: plan.hop ?? Infinity };
  });
  const phone = new THREE.Group(), screen = new THREE.MeshBasicMaterial({ color: '#0c1730', toneMapped: false });
  {
    const body = new THREE.Mesh(new RoundedBoxGeometry(4.6, 8, 0.7, 4, 0.34), new THREE.MeshStandardMaterial({ color: '#15171d', roughness: 0.3 }));
    body.castShadow = true;
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(7.5 * CLIP, 7.5), screen);
    glass.position.z = 0.37;
    phone.add(body, glass);
    birds.find(b => b.phone).p.upper.add(phone);
  }
  const showing = map => {
    map.colorSpace = THREE.SRGBColorSpace;
    screen.map = map;
    screen.color.set('white');
    screen.needsUpdate = true;
  };

  // --- Your spot: every block's edges in chalk, over a body that hides the far side
  const you = makePenguin(SIZE), chalk = [], blocks = [];
  you.root.position.set(YOU[0], 0, YOU[1]);
  you.root.rotation.y = -0.12;
  you.update(0, 0.001, 0, 0);
  {
    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry()).attributes.position;
    const line = new THREE.LineBasicMaterial({ color: 'white', transparent: true, opacity: 0.9, toneMapped: false });
    const plain = new THREE.MeshBasicMaterial({ toneMapped: false, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 });
    const drawn = { '0b0f1e': '#ffffff', ff8a2b: '#9db8ff', ffffff: '#3f6df5', '1f3a9e': '#2f60ee' };
    const meshes = [], matrix = new THREE.Matrix4(), colour = new THREE.Color(), corner = new THREE.Vector3();
    you.root.traverse(o => { if (o.isInstancedMesh && !o.parent.isInstancedMesh) meshes.push(o); }); // the blocks, not the filling inside them
    for (const mesh of meshes) {
      const points = [], body = new THREE.InstancedMesh(mesh.geometry, plain, mesh.count), places = [];
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        const place = new THREE.Vector3().setFromMatrixPosition(matrix);
        places.push(place);
        body.setMatrixAt(i, matrix);
        mesh.getColorAt(i, colour);
        body.setColorAt(i, colour.set(drawn[colour.getHexString()]));
        for (let k = 0; k < edges.count; k++) points.push(...corner.fromBufferAttribute(edges, k).add(place));
      }
      const lines = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3)), line);
      mesh.parent.add(body, lines);
      chalk.push(body, lines);
      mesh.visible = mesh.children[0].visible = false; // its filling only shows once every block has landed
      blocks.push({ mesh, places, base: mesh.parent.position.y });
    }
  }
  scene.add(you.root);

  // An arrow from the headline to your spot, drawn on the view rather than the floor so it's always easy to read.
  // On phones the headline is too far away, so there it starts at the word "you".
  const label = ([left, top, w, h], draw) => {
    const depth = new THREE.Vector3(YOU[0], 0.08, YOU[1]).applyMatrix4(camera.matrixWorldInverse).z;
    const unit = -depth * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / WIDE[1];
    const map = drawing(w * 3, h * 3, x => {
      x.scale(3, 3);
      x.fillStyle = x.strokeStyle = 'white';
      x.lineWidth = 4;
      x.lineCap = x.lineJoin = 'round';
      x.font = '56px "Gochi Hand"';
      draw(x);
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w * unit, h * unit), new THREE.MeshBasicMaterial({ map, transparent: true, depthTest: false, toneMapped: false }));
    mesh.position.set((left + w / 2 - WIDE[0] / 2) * unit, (WIDE[1] / 2 - top - h / 2) * unit, depth).applyMatrix4(camera.matrixWorld);
    mesh.quaternion.copy(camera.quaternion);
    mesh.renderOrder = 2;
    scene.add(mesh);
    return mesh;
  };
  const wideLabel = label([428, 287, 214, 146], x => { x.lineWidth = 7; x.stroke(new Path2D('M6 23C68-4 156 10 191 115M161 95l30 23 15-35')); });
  const tallLabel = label([590, 292, 120, 104], x => { x.fillText('you', 4, 40); x.stroke(new Path2D('M92 34C110 40 114 62 104 90M92 78l11 14 13-13')); });

  // --- Moving
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), ball = new THREE.Sphere(), spot = new THREE.Vector3(), matrix = new THREE.Matrix4();
  const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.1);
  let pointer = null, over = null, arrived = Infinity, joined = Infinity, real = false;
  const middle = (p, size, slide) => { ball.center.copy(p.root.position); ball.center.y += slide ? 0 : 7 * size + p.upper.position.y * size; ball.radius = 7 * size; return ball; };

  const fillIn = now => {
    const t = now - joined;
    if (t < 0) return;
    let done = true;
    for (const { mesh, places, base } of blocks) {
      mesh.visible = true;
      places.forEach(({ x, y, z }, i) => {
        const k = out((t - (base + y) * 0.1 - (i * 7 % 10) * 0.025) / 0.45);
        if (k < 1) done = false;
        mesh.setMatrixAt(i, matrix.makeScale(0.95 * k, 0.95 * k, 0.95 * k).setPosition(x, y + (1 - k) * 9, z));
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (!done) return;
    real = true;
    for (const c of chalk) c.visible = false;
    for (const { mesh } of blocks) mesh.children[0].visible = true;
    for (const p of [you, ...birds.map(b => b.p)]) p.hop = 0; // everybody cheers
  };

  return {
    resize(width, height, sharpness) {
      renderer.setPixelRatio(sharpness);
      renderer.setSize(width, height, false);
      // The top stays put, so the penguins stand beside the words and the floor runs on under the links.
      const scale = Math.min(width, WIDEST) / WIDE[0], w = width / scale;
      camera.setViewOffset(...WIDE, (WIDE[0] - w) / 2, TOP, w, height / scale);
      tallLabel.visible = false;
    },
    // For taking the pictures
    take(pixels, phone) {
      const view = phone ? TALL : PICTURE;
      renderer.setPixelRatio(1);
      renderer.setSize(pixels, pixels * view[3] / view[2], false);
      camera.setViewOffset(...WIDE, ...view);
      wideLabel.visible = birds.at(-1).p.root.visible = !phone; // the one sliding in would be cut in half
      tallLabel.visible = phone;
    },
    compile: () => renderer.compileAsync(scene, camera),
    show: showing,
    play(video) { showing(new THREE.VideoTexture(video)); },
    arrive(now) { arrived = now; },
    join(now) { if (joined === Infinity) joined = now; },
    // x and y run from 0 to 1 across the canvas
    point(x, y) { pointer = [x * 2 - 1, 1 - y * 2]; },
    leave() { pointer = over = null; },
    // Clicking a penguin makes it jump. Returns true if it was your spot instead.
    poke() {
      if (over === you && !real) return true;
      for (const p of [over, birds.find(b => b.on != null && birds[b.on].p === over)?.p]) if (p && p.hop < 0) p.hop = 0;
    },
    draw(now, dt) {
      over = null;
      let looking = false;
      if (pointer) {
        ray.setFromCamera(ndc.fromArray(pointer), camera);
        let nearest = Infinity;
        for (const { p, size, slide } of [...birds, { p: you, size: SIZE }]) {
          const far = ray.ray.origin.distanceTo(p.root.position);
          if (far < nearest && ray.ray.intersectsSphere(middle(p, size, slide))) { nearest = far; over = p; }
        }
        looking = Boolean(ray.ray.intersectPlane(floor, spot));
      }
      const towards = (p, yaw, otherwise, most = 1.1) => {
        if (!looking) return otherwise;
        const angle = Math.atan2(spot.x - p.root.position.x, spot.z - p.root.position.z) - yaw;
        return clamp(Math.atan2(Math.sin(angle), Math.cos(angle)), -most, most);
      };
      for (const b of birds) {
        const { p, yaw } = b;
        if (now > b.next) {
          if (p.hop < 0) p.hop = 0;
          b.next = now + b.hop * (0.8 + Math.random() * 0.5);
        }
        // Left alone, they glance around every few seconds.
        const glance = Math.sin(now * 0.45 + p.seed * 7) > 0.55 ? -b.look : b.look;
        p.update(now, dt, 0, towards(p, yaw, b.peek ? b.look : glance, b.slide ? 0.45 : 1.1)); // lying down, it can't turn as far
        if (b.peek) p.root.rotation.z = 0.09 + Math.sin(now * 1.3) * 0.07;
        if (b.on != null) p.root.position.y = (14 + birds[b.on].p.upper.position.y) * birds[b.on].size;
        if (b.phone) {
          const wave = Math.sin(now * 1.9) * 0.06;
          p.right.rotation.z = 1.45 + wave;
          phone.position.set(10.4, 9.4 + wave * 7, 1.5);
          phone.rotation.set(-0.1, -0.1, -0.12 + wave);
        }
        if (b.slide) {
          const left = (1 - out((now - arrived) / SLIDING)) * SLIDE;
          p.root.position.set(b.x - Math.sin(yaw) * left, 4.1 * b.size, b.z - Math.cos(yaw) * left);
          p.head.rotation.x = -1.15;
          for (const side of [p.left, p.right]) side.rotation.z = Math.sign(side.rotation.z) * lerp(0.9 + Math.sin(now * 2.6) * 0.15, 1.5, Math.min(1, left * 3));
        }
      }
      if (real) you.update(now, dt, 0, towards(you, -0.12, 0));
      else fillIn(now);
      renderer.render(scene, camera);
      return over !== null;
    },
  };
}
