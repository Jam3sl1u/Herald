import { N8AOPass } from 'n8ao';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import './pneumatic.css';
import { alertDesk } from '../kit/alert.js';
import { check, OUTCOME, POSTS, type Level, type Post, type Result } from '../kit/check.js';
import { ease, fonts, gsap, ready, ScrollTrigger, smoothScroll, still, touch } from '../kit/motion.js';
import { createCapsule, glass, layPipe, ride, type Pipe } from '../kit/pipes.js';
import { createStage, drawn, pointer } from '../kit/stage.js';
import { tester } from '../kit/tester.js';

const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => root.querySelector<T>(selector)!;
const SET = '#ff7a1c', DEEP = '#3b0713', PALE = '#fff4e8';
const CHANNELS = ['#rides', '#drivers', '#general', '#events'];
const narrow = matchMedia('(max-width: 900px)').matches;
const lenis = smoothScroll();
await fonts('780 100px "Gabarito Variable"', '480 18px "Gabarito Variable"');

const camera = new THREE.PerspectiveCamera(26, 1, 1, 90);
const stage = createStage($<HTMLCanvasElement>('#works'), camera, { alpha: false, shadows: true, density: 1.75 });
const view = { x: 0, y: 7.2, far: 31 };
/** Sends one post through the pipes. Set once the scene exists. */
let send: (post: Post, result: Result) => void = () => {};
let setTray: (state: string) => void = () => {};

if (stage) {
  const { scene, renderer } = stage;
  scene.background = new THREE.Color(SET);
  const solid = new THREE.MeshStandardMaterial({ color: SET, roughness: .62 });
  const clear = glass(PALE);
  const sun = new THREE.DirectionalLight('#fff', 1.9);
  sun.position.set(-7, 9, 13);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 5;
  sun.shadow.bias = -.0006;
  Object.assign(sun.shadow.camera, { left: -17, right: 17, top: 17, bottom: -17, near: 1, far: 44 });
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), solid);
  wall.position.z = -1.5;
  wall.receiveShadow = true;
  scene.add(sun, sun.target, new THREE.HemisphereLight('#fff', '#ffb27a', 1.75), wall);

  const LAY = { radius: .5, bend: 1.15, solid, clear };
  const inlets = [-6, -2, 2, 6].map((x, i) => layPipe([[x, 22, 0], [x, i === 0 || i === 3 ? 7.6 : 5.7, 0], [x * .2, i === 0 || i === 3 ? 7.6 : 5.7, 0], [x * .2, 3, 0]].map(([a, b, c]) => [a, b, c + (i === 0 || i === 3 ? 0 : 0)] as [number, number, number]), { ...LAY, bend: Math.min(1.15, Math.abs(x) * .39), radius: .42 }));
  const outlets: Record<Level | 'none', Pipe> = {
    none: layPipe([[-1.9, 1, 0], [-5.4, 1, 0], [-5.4, -2.6, 0]], LAY),
    low: layPipe([[0, -1, 0], [0, -5.6, 0], [-5.4, -5.6, 0], [-5.4, -10.6, 0]], LAY),
    medium: layPipe([[0, -1, 0], [0, -10.6, 0]], LAY),
    high: layPipe([[0, -1, 0], [0, -5.6, 0], [5.4, -5.6, 0], [5.4, -10.6, 0]], LAY),
  };
  const drain = layPipe([[5.4, -14.2, 0], [5.4, -18.5, 0], [1.5, -18.5, 0], [1.5, -30, 0]], { ...LAY, radius: .7 });
  const telegram = layPipe([[7.3, -12, 0], [10.4, -12, 0], [10.4, -8, 0], [24, -8, 0]], { ...LAY, radius: .24, bend: .7 });
  scene.add(...inlets.map(pipe => pipe.group), ...Object.values(outlets).map(pipe => pipe.group), drain.group, telegram.group);
  const joint = new THREE.Mesh(new THREE.SphereGeometry(1.12, 48, 32), solid);
  joint.position.set(0, -5.6, 0);
  joint.castShadow = joint.receiveShadow = true;
  scene.add(joint);

  // Each inlet has a sleeve with its channel's name on it.
  CHANNELS.forEach((name, i) => {
    const print = drawn(1024, 256, ctx => {
      ctx.fillStyle = PALE; ctx.fillRect(0, 0, 1024, 256);
      ctx.fillStyle = DEEP; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '780 150px "Gabarito Variable"';
      ctx.fillText(name, 512, 136);
    }, renderer);
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(.6, .6, .92, 48, 1, true, -1.35, 2.7), new THREE.MeshStandardMaterial({ map: print, roughness: .7, side: THREE.DoubleSide }));
    sleeve.position.set([-6, -2, 2, 6][i], 10.4 + (i % 2) * 1.3, 0);
    sleeve.scale.set(1.06, 1, 1.06);
    sleeve.castShadow = true;
    scene.add(sleeve);
  });

  // The gauge. Its marks are Herald's real limits.
  const angle = (score: number) => THREE.MathUtils.lerp(2.36, -2.36, Math.min(score, 100) / 100);
  const drum = new THREE.Group();
  drum.position.set(0, 1, 0);
  const shell = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.15, 1.7, 80), solid);
  shell.rotation.x = Math.PI / 2;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1.98, .2, 24, 90), solid);
  rim.position.z = .88;
  const dial = drawn(1024, 1024, ctx => {
    ctx.fillStyle = PALE; ctx.fillRect(0, 0, 1024, 1024);
    ctx.translate(512, 512);
    const arc = (from: number, to: number, color: string) => { ctx.beginPath(); ctx.arc(0, 0, 410, Math.PI / 2 - angle(from) - Math.PI, Math.PI / 2 - angle(to) - Math.PI); ctx.strokeStyle = color; ctx.lineWidth = 74; ctx.stroke(); };
    arc(0, 25, '#f3ddc6'); arc(25, 45, '#ffc48f'); arc(45, 75, SET); arc(75, 100, DEEP);
    ctx.fillStyle = DEEP; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '780 92px "Gabarito Variable"';
    for (const mark of [25, 45, 75]) { const a = angle(mark); ctx.fillText(String(mark), -Math.sin(a) * 290, -Math.cos(a) * 290); }
  }, renderer);
  const face = new THREE.Mesh(new THREE.CircleGeometry(1.94, 80), new THREE.MeshStandardMaterial({ map: dial, roughness: .8 }));
  face.position.z = .87;
  face.receiveShadow = true;
  const needle = new THREE.Group();
  const hand = new THREE.Mesh(new THREE.CapsuleGeometry(.06, 1.25, 6, 14), new THREE.MeshStandardMaterial({ color: DEEP, roughness: .4 }));
  hand.position.y = .52;
  const hub = new THREE.Mesh(new THREE.SphereGeometry(.2, 28, 20), hand.material);
  needle.add(hand, hub);
  needle.position.z = 1.06;
  drum.add(shell, rim, face, needle);
  for (const part of [shell, rim, hand]) part.castShadow = part.receiveShadow = true;
  scene.add(drum);
  const gauge = { now: 0, speed: 0, goal: 0 };

  // Three trays, and a bell on the busiest one.
  const TRAYS: Record<Level, number> = { low: -5.4, medium: 0, high: 5.4 };
  const tray = (x: number) => {
    const group = new THREE.Group();
    const wide = 3.7, deep = 2.4, tall = 1.25, thick = .2;
    const put = (w: number, h: number, d: number, px: number, py: number, pz: number) => { const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), solid); mesh.position.set(px, py, pz); mesh.castShadow = mesh.receiveShadow = true; group.add(mesh); };
    put(wide, thick, deep, 0, 0, 0); put(thick, tall, deep, -wide / 2, tall / 2, 0); put(thick, tall, deep, wide / 2, tall / 2, 0);
    put(wide, tall * .42, thick, 0, tall * .21, deep / 2); put(wide, tall, thick, 0, tall / 2, -deep / 2);
    group.position.set(x, -13.6, .2);
    scene.add(group);
  };
  Object.values(TRAYS).forEach(tray);
  const bell = new THREE.Group();
  const cup = new THREE.Mesh(new THREE.LatheGeometry([[0, .5], [.2, .48], [.36, .34], [.42, .05], [.56, -.2], [.56, -.27], [0, -.27]].map(([x, y]) => new THREE.Vector2(x, y)), 48), new THREE.MeshStandardMaterial({ color: DEEP, roughness: .3, metalness: .2 }));
  const clapper = new THREE.Mesh(new THREE.SphereGeometry(.13, 20, 14), cup.material);
  clapper.position.y = -.34;
  bell.add(cup, clapper);
  bell.scale.setScalar(1.5);
  bell.position.set(8.2, -9.1, .5);
  cup.castShadow = true;
  scene.add(bell);
  let ringing = 0;

  type Trip = { body: THREE.Group; stage: 'in' | 'read' | 'out' | 'fall' | 'rest'; pipe: Pipe; far: number; wait: number; score: number; level: Level | 'none'; mine: boolean; speed: THREE.Vector3; ring: number };
  const trips: Trip[] = [];
  const pile: Trip[] = [];
  function start(channel: number, score: number, level: Level | 'none', mine: boolean, back = 0) {
    const body = createCapsule(.42, mine ? DEEP : PALE, mine ? PALE : '#e85f06');
    scene.add(body);
    trips.push({ body, stage: 'in', pipe: inlets[channel], far: back, wait: 0, score, level, mine, speed: new THREE.Vector3(), ring: 0 });
  }
  const remove = (trip: Trip) => {
    trip.body.removeFromParent();
    trip.body.traverse(part => { if (part instanceof THREE.Mesh) { part.geometry.dispose(); (part.material as THREE.Material).dispose(); } });
    for (const list of [trips, pile]) if (list.includes(trip)) list.splice(list.indexOf(trip), 1);
  };

  function move(trip: Trip, dt: number) {
    const { body } = trip;
    if (trip.stage === 'in') {
      trip.far += dt * (trip.mine ? 12 : 7.5);
      ride(body, trip.pipe, trip.far);
      if (trip.far >= trip.pipe.length) { trip.stage = 'read'; trip.wait = trip.mine ? 1.1 : .35; body.visible = false; gauge.goal = trip.score; }
    } else if (trip.stage === 'read') {
      trip.wait -= dt;
      if (trip.wait <= 0) { trip.stage = 'out'; trip.pipe = outlets[trip.level]; trip.far = 0; body.visible = true; }
    } else if (trip.stage === 'out') {
      trip.far += dt * (trip.mine ? 9 : 7.5);
      ride(body, trip.pipe, trip.far);
      if (trip.far >= trip.pipe.length) {
        trip.stage = 'fall';
        trip.speed.set((Math.random() - .5) * 1.4, -5, Math.random() * .8);
        if (trip.level === 'high') ringing = 1;
      }
    } else if (trip.stage === 'fall') {
      trip.speed.y -= 26 * dt;
      body.position.addScaledVector(trip.speed, dt);
      body.rotation.z += trip.speed.x * dt * 2.6;
      if (trip.level === 'none') { body.scale.multiplyScalar(Math.exp(-3.2 * dt)); if (body.scale.x < .05) remove(trip); return; }
      const floor = -13.05;
      if (body.position.y < floor) {
        body.position.y = floor;
        if (Math.abs(trip.speed.y) > 3) trip.speed.y *= -.28;
        else { trip.stage = 'rest'; trip.wait = trip.mine ? 14 : 5; }
        body.rotation.z = Math.PI / 2 + (Math.random() - .5) * .5;
      }
    } else {
      trip.wait -= dt;
      if (trip.wait < 0) { body.scale.multiplyScalar(Math.exp(-5 * dt)); if (body.scale.x < .05) remove(trip); }
    }
  }

  // The four copies that wait in the tray for the alert further down the page.
  const copies = Array.from({ length: 4 }, (_, i) => {
    const body = createCapsule(.42, DEEP, PALE);
    const home = new THREE.Vector3(4.5 + (i % 3) * .95 - (i > 2 ? -.45 : 0), -13.05 + (i > 2 ? .7 : 0), .35 + (i % 2) * .25);
    body.position.copy(home);
    body.rotation.set(0, 0, .5 + i * .35);
    scene.add(body);
    return { body, home, fall: 0 };
  });
  // Old posts on their way out, and the valve at the end of the page.
  const flushed = Array.from({ length: 5 }, () => { const body = createCapsule(.56, PALE, '#e85f06'); scene.add(body); return body; });
  const wheel = new THREE.Group();
  const iron = new THREE.MeshStandardMaterial({ color: DEEP, roughness: .4 });
  const hoop = new THREE.Mesh(new THREE.TorusGeometry(1.75, .2, 20, 72), iron);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(.42, 32, 20), iron);
  wheel.add(hoop, knob, ...[0, 1, 2, 3, 4].map(i => { const spoke = new THREE.Mesh(new THREE.CapsuleGeometry(.12, 1.5, 4, 12), iron); spoke.rotation.z = i * Math.PI * .4; spoke.position.set(-Math.sin(i * Math.PI * .4) * .9, Math.cos(i * Math.PI * .4) * .9, 0); return spoke; }));
  wheel.traverse(part => { part.castShadow = true; });
  wheel.position.set(1.5, -26, 1.5);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(.95, .95, 2.3, 40), solid);
  stem.rotation.x = Math.PI / 2;
  stem.position.set(1.5, -26, 0);
  stem.castShadow = stem.receiveShadow = true;
  scene.add(wheel, stem);
  const open = $('#setup .cta');
  const twist = (turns: number) => { if (!still) gsap.to(wheel.rotation, { z: -turns * Math.PI, duration: 1.4, ease: 'power3.out' }); };
  for (const [event, turns] of [['pointerenter', 1], ['focus', 1], ['pointerleave', 0], ['blur', 0]] as const) open.addEventListener(event, () => twist(turns));

  let tipped = false;
  setTray = state => {
    tipped = state === 'deleted';
    if (still) copies.forEach(copy => { copy.body.visible = !tipped; });
    else if (state === 'claimed') copies.forEach(({ body }, i) => gsap.fromTo(body.position, { y: body.position.y }, { y: '+=.7', duration: .28, delay: i * .05, yoyo: true, repeat: 1, ease: 'power2.out' }));
    else if (tipped) copies.forEach(({ body, home }, i) => gsap.timeline({ delay: i * .16 }).to(body.position, { x: 5.4, y: -14.4, z: 0, duration: .35, ease: 'power2.in' }).to(body.rotation, { z: 0, duration: .3 }, 0).to(body.position, { y: -18, duration: .5, ease: 'none' }).set(body, { visible: false }).set(body.position, { x: home.x, y: home.y, z: home.z }));
    else copies.forEach(({ body, home }, i) => { if (!body.visible) { body.visible = true; gsap.fromTo(body.position, { y: home.y + 5 }, { y: home.y, duration: .8, delay: i * .08, ease: 'bounce.out' }); body.rotation.z = .5 + i * .35; } });
    stage.touch();
  };

  send = (post, result) => {
    trips.filter(trip => trip.mine).forEach(remove);
    if (still) { gauge.goal = result.score; stage.touch(); return; }
    for (let i = 0; i < post.channels; i++) start(i, result.automatic ? 100 : result.score, result.level, true, 8 - i * 1.1);
  };

  // Everyday traffic. Most posts are fine, so most of them leave by the first pipe.
  let gap = 0;
  const traffic = () => {
    const luck = Math.random();
    const level: Level | 'none' = luck < .74 ? 'none' : luck < .88 ? 'low' : luck < .96 ? 'medium' : 'high';
    const score = { none: Math.random() * 20, low: 25 + Math.random() * 18, medium: 46 + Math.random() * 26, high: 78 + Math.random() * 20 }[level];
    start(Math.floor(Math.random() * 4), score, level, false);
  };
  for (let i = 0; i < 6; i++) { traffic(); trips[i].far = 3 + i * 2.4; }

  // Soft shading in the corners is what makes a one-color set readable. Phones go without it.
  if (!touch && !still) {
    const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    const shade = new N8AOPass(scene, camera, 1, 1);
    Object.assign(shade.configuration, { aoRadius: 1.5, distanceFalloff: 1, intensity: 2.6, color: new THREE.Color('#8f2400'), halfRes: true, gammaCorrection: false });
    composer.addPass(shade);
    composer.addPass(new OutputPass());
    stage.onResize((width, height) => { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(width, height); });
    stage.render = () => composer.render();
  }

  const target = new THREE.Vector3();
  stage.onFrame(({ dt, time }) => {
    if (!still) {
      gap -= dt;
      if (gap < 0 && trips.length < 16) { traffic(); gap = .5 + Math.random() * .7; }
      for (const trip of [...trips]) move(trip, dt);
      gauge.speed += ((gauge.goal - gauge.now) * 70 - gauge.speed * 9) * dt;
      gauge.now += gauge.speed * dt;
      ringing = Math.max(0, ringing - dt * .7);
      bell.rotation.z = Math.sin(time * 26) * .42 * ringing;
    } else gauge.now = gauge.goal;
    flushed.forEach((body, i) => ride(body, drain, (time * 3.2 + i * drain.length / 5) % drain.length));
    needle.rotation.z = angle(Math.max(-3, Math.min(104, gauge.now)));

    // Wide screens keep the pipes on the right. Narrow ones keep them above the text.
    const ratio = stage.width / stage.height;
    const far = narrow ? view.far * 1.15 : view.far * Math.max(1, 1.45 / ratio);
    const half = Math.tan(THREE.MathUtils.degToRad(13)) * far;
    target.set(view.x - (narrow ? 0 : half * ratio * .4), view.y - (narrow ? half * .42 : 0), 0);
    camera.position.x = ease(camera.position.x, target.x + 5.2 + pointer.x * .9, still ? 99 : 5, dt);
    camera.position.y = ease(camera.position.y, target.y + 3.6 + pointer.y * .6, still ? 99 : 5, dt);
    camera.position.z = ease(camera.position.z, far, still ? 99 : 5, dt);
    camera.lookAt(camera.position.x - 5.2, camera.position.y - 3.6, 0);
    sun.target.position.set(0, camera.position.y - 3.6, 0);
    sun.position.set(-7, camera.position.y + 6, 13);
  });
  camera.position.set(-3, 11, 31);

  const STOPS: [string, typeof view][] = [['#gauge', { x: 0, y: 1.6, far: 21 }], ['#ways', { x: 0, y: -6.8, far: 33 }], ['#person', { x: 6.1, y: -11.7, far: 15.5 }], ['#drain', { x: 3.4, y: -18, far: 24 }], ['#setup', { x: 1.5, y: -26, far: 22 }]];
  if (still) {
    for (const [trigger, to] of STOPS) ScrollTrigger.create({ trigger, start: 'top 60%', onEnter: () => { Object.assign(view, to); stage.touch(); }, onLeaveBack: () => { Object.assign(view, STOPS[STOPS.findIndex(stop => stop[0] === trigger) - 1]?.[1] ?? { x: 0, y: 7.2, far: 31 }); stage.touch(); } });
  } else for (const [trigger, to] of STOPS) gsap.to(view, { ...to, ease: 'sine.inOut', immediateRender: false, scrollTrigger: { trigger, start: 'top bottom', end: 'top 10%', scrub: true } });
}

let current: { post: Post; result: Result } = { post: POSTS[0], result: check(POSTS[0]) };
tester($('.hero'), (result, post) => {
  current = { post, result };
  $('.ticket .said').textContent = post.text.trim() || 'Nothing to read yet';
  $('.found').innerHTML = result.reasons.map(reason => `<li><span>${reason.label[0].toUpperCase()}${reason.label.slice(1)}</span><span>${reason.points ? `+${reason.points}` : 'High at once'}</span></li>`).join('') || '<li>No rules apply.</li>';
  $('.sum').textContent = result.automatic ? `${OUTCOME[result.level].name}, whatever the points say` : `The gauge reads ${result.score}`;
  for (const way of document.querySelectorAll<HTMLElement>('[data-way]')) way.classList.toggle('on', way.dataset.way === result.level);
});
const follow = () => {
  send(current.post, current.result);
  if (still) { $('#gauge').scrollIntoView(); return; }
  // Ride along: down to the gauge, a pause to read it, then on to the way out.
  lenis?.scrollTo('#gauge', { duration: 2.2, onComplete: () => { setTimeout(() => { if (Math.abs(scrollY - $('#gauge').offsetTop) < innerHeight * .3) lenis?.scrollTo('#ways', { duration: 1.6 }); }, 1500); } });
};
$('.send').addEventListener('click', follow);
alertDesk($('.alert'), state => setTray(state));

ScrollTrigger.refresh();
ready();
