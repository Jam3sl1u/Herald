import Matter from 'matter-js';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { clamp, small, still, touch } from './motion.js';
import { layPipe } from './pipes.js';
import { createStage, drawn, pointer } from './stage.js';

/** 0 is harmless, then low, medium and high. */
export type Size = 0 | 1 | 2 | 3;
type Marble = { body: Matter.Body; size: Size; bin: number; age: number; fade: number; roll: number };
type Box = { x: number; y: number; w: number; h: number; angle: number };

const { Bodies, Body, Composite, Engine } = Matter;
const MARBLE = 1, SOLID = 2, GATES = [4, 8, 16], HATCH = 32, STOPS = [64, 128, 256];
const STEP = 1000 / 60;
/** How often each size comes down the pipe, out of 20. Most posts are harmless. */
const MIX: Size[] = [0, 0, 1, 0, 3, 0, 0, 2, 0, 0, 1, 0, 0, 3, 0, 2, 0, 0, 1, 0];
const HOLDS = [0, 9, 7, 5];

/**
 * A marble run built from the page itself: headings are planks, and the sorter is ordinary HTML.
 * Matter.js moves the marbles in page pixels, and three.js draws them on a canvas that travels with the window.
 */
export function createRun(canvas: HTMLCanvasElement, page: HTMLElement, options: { colors: [string, string][]; onHigh: () => void }) {
  const camera = new THREE.OrthographicCamera(0, 1, 0, -1, -600, 600);
  const stage = createStage(canvas, camera, { shadows: true });
  if (!stage) return null;
  const { scene, renderer } = stage;
  const spare = touch ? 160 : 0;
  if (spare) canvas.style.height = `calc(100lvh + ${spare * 2}px)`;

  const scale = small ? .56 : clamp(innerWidth / 1440, .7, 1.25);
  const RADIUS = [10.5, 16, 23, 32].map(radius => radius * scale);
  document.querySelectorAll<HTMLElement>('[data-gate]').forEach(gap => gap.style.setProperty('--fit', String(RADIUS[Number(gap.dataset.gate)] * 2 + 10 * scale)));

  // Light, and the wall behind the page that catches shadows.
  const room = new THREE.PMREMGenerator(renderer);
  scene.environment = room.fromScene(new RoomEnvironment(), .03).texture;
  scene.environmentIntensity = .75;
  const sun = new THREE.DirectionalLight('#fff', 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 3;
  sun.shadow.bias = -.0015;
  sun.shadow.normalBias = .8;
  scene.add(sun, sun.target);
  const shade = new THREE.ShadowMaterial({ color: '#0a1230', opacity: .2 });
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shade);
  wall.receiveShadow = true;
  wall.renderOrder = 1;
  scene.add(wall);

  // The marbles: glossy, with a swirl that shows them rolling.
  const ball = new THREE.SphereGeometry(1, small ? 28 : 48, small ? 20 : 32);
  const meshes = options.colors.map(([base, swirl]) => {
    const map = drawn(512, 256, ctx => {
      ctx.fillStyle = base; ctx.fillRect(0, 0, 512, 256);
      ctx.fillStyle = swirl;
      for (let band = 0; band < 2; band++) {
        ctx.beginPath();
        const at = (y: number, edge: number) => band * 256 + 60 + edge + Math.sin(y / 256 * Math.PI * 1.6 + band) * 62;
        for (let y = 0; y <= 256; y += 4) ctx.lineTo(at(y, 0), y);
        for (let y = 256; y >= 0; y -= 4) ctx.lineTo(at(y, 34 + Math.sin(y / 256 * Math.PI) * 44), y);
        ctx.fill();
      }
    });
    const mesh = new THREE.InstancedMesh(ball, new THREE.MeshPhysicalMaterial({ map, roughness: .22, clearcoat: 1, clearcoatRoughness: .04 }), 90);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    scene.add(mesh);
    return mesh;
  });

  const engine = Engine.create({ gravity: { x: 0, y: 1, scale: .001 } });
  let marbles: Marble[] = [];
  let fixed: Matter.Body[] = [];
  let hatch: Matter.Body[] = [];
  let blocks: THREE.Mesh[] = [];
  let gates: { x: number; w: number; y: number; size: number }[] = [];
  let bins: Box[] = [];
  let balls: (Box & { size: Size })[] = [];
  let tray: Box | null = null;
  let mouth = { x: 0, y: 0 };
  let pipe: THREE.Group | null = null;
  const steel = new THREE.MeshPhysicalMaterial({ color: '#ff7a1c', roughness: .4, clearcoat: .5 });

  /** Where an element sits on the page before its own rotation, and how far it leans. */
  function place(element: HTMLElement): Box {
    let x = 0, y = 0;
    for (let up: HTMLElement | null = element; up && up !== page; up = up.offsetParent as HTMLElement | null) { x += up.offsetLeft; y += up.offsetTop; }
    return { x: x + element.offsetWidth / 2, y: y + element.offsetHeight / 2, w: element.offsetWidth, h: element.offsetHeight, angle: ((parseFloat(getComputedStyle(element).getPropertyValue('--lean')) || 0) * Math.PI) / 180 };
  }
  function solid({ x, y, w, h, angle }: Box, category = SOLID, seen = true) {
    const body = Bodies.rectangle(x, y, w, h, { isStatic: true, angle, friction: 0, restitution: .25, collisionFilter: { category, mask: MARBLE } });
    fixed.push(body);
    Composite.add(engine.world, body);
    if (!seen) return body;
    // An unseen block in the same spot, so that planks cast and catch shadows. The plank itself is HTML.
    const block = new THREE.Mesh(new THREE.BoxGeometry(w, h, 44), shade);
    block.position.set(x, -y, 0);
    block.rotation.z = -angle;
    block.castShadow = block.receiveShadow = true;
    scene.add(block);
    blocks.push(block);
    return body;
  }

  function build() {
    Composite.clear(engine.world, false);
    blocks.forEach(block => { block.removeFromParent(); block.geometry.dispose(); });
    fixed = []; blocks = []; hatch = [];
    const width = page.clientWidth, height = page.clientHeight;
    for (const side of [-60, width + 60]) solid({ x: side, y: height / 2, w: 120, h: height * 1.2, angle: 0 }, SOLID, false);
    page.querySelectorAll<HTMLElement>('.plank').forEach(plank => solid(place(plank)));

    const rail = page.querySelector<HTMLElement>('.rail')!;
    const whole = place(rail);
    gates = [];
    rail.querySelectorAll<HTMLElement>('i').forEach(part => {
      const off = part.offsetLeft + part.offsetWidth / 2 - rail.offsetWidth / 2;
      const box = { x: whole.x + Math.cos(whole.angle) * off, y: whole.y + Math.sin(whole.angle) * off, w: part.offsetWidth, h: whole.h, angle: whole.angle };
      if (part.dataset.gate === undefined) { solid(box); return; }
      // Bigger marbles roll straight over a gap. Only the size it was cut for falls in.
      const size = Number(part.dataset.gate);
      gates.push({ x: box.x, w: box.w, y: box.y, size });
      solid({ ...box, w: box.w + 4 }, GATES[size], false);
      // An unseen stop past each gap, for that size alone, catches marbles that arrive mid-bounce.
      solid({ x: box.x + box.w / 2 + 8, y: box.y - 150, w: 16, h: 300, angle: 0 }, STOPS[size], false);
    });
    bins = [...page.querySelectorAll<HTMLElement>('.bin')].map(place);
    bins.forEach((bin, i) => {
      const edge = small ? 6 : 10;
      const guide = bin.y - bin.h / 2 - (whole.y + Math.sin(whole.angle) * (bin.x - whole.x));
      for (const side of [-1, 1]) {
        const x = bin.x + side * (bin.w / 2 - edge / 2);
        solid({ x, y: bin.y, w: edge, h: bin.h, angle: 0 });
        // Unseen guides reach up to the rail, so nothing bounces into the wrong bin.
        const up = i === 3 && side === 1 ? guide + 260 : Math.max(0, guide - 34 * scale);
        solid({ x, y: bin.y - bin.h / 2 - up / 2, w: edge, h: up, angle: 0 }, SOLID, false);
      }
      if (i) solid({ x: bin.x, y: bin.y + bin.h / 2 + 20, w: bin.w, h: 40 + edge, angle: 0 }, SOLID, false);
    });

    tray = place(page.querySelector<HTMLElement>('.tray')!);
    for (const side of [-1, 1]) solid({ x: tray.x + side * (tray.w / 2 - 5), y: tray.y, w: 10, h: tray.h, angle: 0 });
    hatch = [solid({ x: tray.x, y: tray.y + tray.h / 2 + 10, w: tray.w, h: 40, angle: 0 }, HATCH, false)];
    balls = [...page.querySelectorAll<HTMLElement>('[data-ball]')].map(spot => ({ ...place(spot), size: Number(spot.dataset.ball) as Size }));

    // The pipe that feeds the first plank.
    const top = page.querySelector<HTMLElement>('.plank')!;
    const at = place(top);
    mouth.x = small ? width * .42 : width * .285;
    mouth.y = at.y - at.h / 2 + Math.tan(at.angle) * (mouth.x - at.x) - (small ? 46 : 78);
    pipe?.removeFromParent();
    const radius = RADIUS[3] * 1.22;
    pipe = layPipe([[mouth.x, 80, 0], [mouth.x, -mouth.y, 0]], { radius, bend: 0, solid: steel, clear: steel, gap: 4000 }).group;
    pipe.children.forEach(part => { part.castShadow = part.receiveShadow = true; part.renderOrder = 3; });
    scene.add(pipe);
    for (const { body } of marbles) Composite.add(engine.world, body);
  }

  function add(size: Size, x: number, y: number, push = 0) {
    const mask = MARBLE | SOLID | HATCH | (STOPS[size] ?? 0) | GATES.reduce((all, gate, i) => (i === size ? all : all | gate), 0);
    const body = Bodies.circle(x, y, RADIUS[size], { friction: 0, frictionStatic: 0, frictionAir: .001, restitution: .38, density: .001, inertia: Infinity, collisionFilter: { category: MARBLE, mask } }, 24);
    Body.setVelocity(body, { x: push, y: 2 });
    const marble: Marble = { body, size, bin: -1, age: 0, fade: 1, roll: Math.random() * 6 };
    marbles.push(marble);
    Composite.add(engine.world, body);
    return marble;
  }
  const fillTray = () => { if (tray) for (let i = 0; i < 4; i++) add(3, tray.x + (i - 1.5) * RADIUS[3] * 1.2, tray.y - tray.h / 2 - 20 - i * RADIUS[3] * 2.1); };

  /** Starts the bins off with a few marbles each, as if the bot had been running for a while. */
  const fillBins = () => bins.forEach((bin, i) => { for (let n = 0; i && n < 6 - i; n++) add(i as Size, bin.x + (n % 3 - 1) * RADIUS[i] * 1.3, bin.y - bin.h / 2 + 30 + n * 14).bin = i; });

  let steps = 0, sent = 0;
  let was = { x: pointer.px, y: pointer.py };
  function step() {
    if (steps++ % 34 === 0 && marbles.length < 85) add(MIX[sent++ % MIX.length], mouth.x + (Math.random() - .5) * 8, mouth.y - RADIUS[3], (Math.random() - .5) * .6);
    const bottom = page.clientHeight;
    for (const marble of marbles) {
      const { body, size } = marble;
      const { x, y } = body.position;
      marble.age++;
      // Matter's circles have flat sides that stick on a gentle slope. So they slide, and the roll is worked out here.
      marble.roll += body.velocity.x / RADIUS[size];
      // A marble that reaches its gap slows down and drops.
      const gate = gates[size];
      if (gate && marble.bin < 0 && Math.abs(x - gate.x) < gate.w * .42 && Math.abs(y - gate.y) < RADIUS[size] * 2 + 24) {
        Body.setVelocity(body, { x: (gate.x - x) * .08, y: Math.max(body.velocity.y, 1) });
        marble.bin = size;
      }
      const last = bins[3];
      if (size === 3 && marble.bin < 0 && last && y > last.y - last.h * .3 && y < last.y + last.h && Math.abs(x - last.x) < last.w / 2) { marble.bin = 3; if (steps > 1500) options.onHigh(); }
      const speed = Math.hypot(body.velocity.x, body.velocity.y);
      if (speed > 17) Body.setVelocity(body, { x: (body.velocity.x * 17) / speed, y: (body.velocity.y * 17) / speed });
      if (y > bottom + 60 || (marble.age > 60 * 80 && marble.bin < 1 && size !== 3)) marble.fade = 0;
    }
    // Full bins let go of their oldest marble.
    for (const size of [1, 2, 3]) {
      const inside = marbles.filter(marble => marble.bin === size && marble.fade === 1);
      if (inside.length > HOLDS[size]) inside[0].fade = .99;
    }
    marbles = marbles.filter(marble => {
      if (marble.fade < 1) marble.fade -= .06;
      if (marble.fade > 0) return true;
      Composite.remove(engine.world, marble.body);
      return false;
    });
    Engine.update(engine, STEP);
  }
  const forward = (count: number) => { for (let i = 0; i < count; i++) step(); };

  // Moving the pointer through marbles pushes them along.
  function nudge() {
    const dx = clamp(pointer.px - was.x, -30, 30), dy = clamp(pointer.py - was.y, -30, 30);
    was = { x: pointer.px, y: pointer.py };
    if (touch || (!dx && !dy)) return;
    const x = pointer.px, y = pointer.py + scrollY;
    for (const { body } of marbles) if (Math.hypot(body.position.x - x, body.position.y - y) < 54) Body.setVelocity(body, { x: body.velocity.x + dx * .16, y: body.velocity.y + dy * .16 });
  }

  const grid = new THREE.Matrix4(), turn = new THREE.Quaternion(), lean = new THREE.Quaternion().setFromEuler(new THREE.Euler(.5, .7, 0)), spot = new THREE.Vector3(), size3 = new THREE.Vector3(), axis = new THREE.Vector3(0, 0, 1);
  let behind = 0;
  stage.onFrame(({ dt }) => {
    if (!still) { nudge(); behind = Math.min(behind + dt * 1000, STEP * 3); while (behind >= STEP) { step(); behind -= STEP; } }
    const { width, height } = stage;
    const top = clamp(scrollY - spare, 0, Math.max(0, page.clientHeight - height));
    canvas.style.transform = `translateY(${top}px)`;
    Object.assign(camera, { left: 0, right: width, top: -top, bottom: -top - height });
    camera.updateProjectionMatrix();
    const middle = -top - height / 2;
    sun.target.position.set(width / 2, middle, 0);
    sun.position.set(width / 2 - 210, middle + 330, 520);
    const view = sun.shadow.camera;
    const reach = Math.max(width, height) * .5 + 120;
    Object.assign(view, { left: -width / 2 - 120, right: width / 2 + 120, top: height / 2 + 120, bottom: -height / 2 - 120, near: 1, far: 1100 + reach * .2 });
    view.updateProjectionMatrix();
    wall.position.set(width / 2, middle, -30);
    wall.scale.set(width, height, 1);

    const counts = [0, 0, 0, 0];
    const put = (size: Size, x: number, y: number, radius: number, angle: number) => {
      if (y < top - 200 || y > top + height + 200 || counts[size] >= 90) return;
      turn.setFromAxisAngle(axis, -angle).multiply(lean);
      meshes[size].setMatrixAt(counts[size]++, grid.compose(spot.set(x, -y, 0), turn, size3.setScalar(radius)));
    };
    for (const { body, size, fade, roll } of marbles) put(size, body.position.x, body.position.y, RADIUS[size] * Math.max(fade, 0), roll);
    // The four samples stand still, two and a half times life size, and roll a little as you scroll.
    for (const { x, y, h, size } of balls) { const radius = RADIUS[size] * (small ? 2.4 : 2.5); put(size, x, y + h / 2 - (small ? 10 : 10) - radius, radius, scrollY * .0035); }
    meshes.forEach((mesh, i) => { mesh.count = counts[i]; mesh.instanceMatrix.needsUpdate = true; });
  });

  build();
  fillTray();
  fillBins();
  forward(1500);
  let seen = `${page.clientWidth} ${page.clientHeight}`;
  new ResizeObserver(() => {
    const now = `${page.clientWidth} ${page.clientHeight}`;
    if (now === seen) return;
    const wider = now.split(' ')[0] !== seen.split(' ')[0];
    seen = now;
    if (wider || still) marbles = [];
    build();
    if (wider || still) { fillTray(); fillBins(); forward(900); }
    stage.touch();
  }).observe(page);
  if (still) addEventListener('scroll', stage.touch, { passive: true });

  return {
    drop(size: Size, x: number, y: number) { add(size, x, y + RADIUS[size] + 2); if (still) { forward(700); stage.touch(); } },
    open() { hatch.forEach(body => { body.collisionFilter.category = 0; }); if (still) { forward(500); stage.touch(); } },
    refill() { hatch.forEach(body => { body.collisionFilter.category = HATCH; }); fillTray(); if (still) { forward(200); stage.touch(); } },
  };
}
