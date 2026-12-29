import './tidings.css';
import * as THREE from 'three';
import { alertDesk } from '../kit/alert.js';
import { createAngel, type Pose } from '../kit/angel.js';
import { OUTCOME, type Result } from '../kit/check.js';
import { createFlock } from '../kit/flock.js';
import { clamp, ease, fonts, gsap, mix, ready, ScrollTrigger, small, smoothScroll, SplitText, still } from '../kit/motion.js';
import { breeze, line } from '../kit/paper.js';
import { createStage, pointer } from '../kit/stage.js';
import { createStar, RAYS } from '../kit/star.js';
import { tester } from '../kit/tester.js';
import { createTown, dice } from '../kit/town.js';
import { DEFAULT_POINTS, RULE_LABELS } from '../rules/rules.js';

const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => root.querySelector<T>(selector)!;
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
/** Pixels in one unit of the 3D scene, so that the scene and the page line up. */
const UNIT = 100;
const FAR = 24;

$('.signs dl').innerHTML = (['repeat_many', 'pricey_giveaway', 'money_bait', 'unknown_link', 'off_platform', 'asks_dm'] as const)
  .map(rule => `<div><dt>${capital(RULE_LABELS[rule])}</dt><dd aria-hidden="true"><div class="ray" style="--worth:${DEFAULT_POINTS[rule] / 45}"></div></dd><dd>${DEFAULT_POINTS[rule]}</dd></div>`).join('')
  + `<div><dt>${capital(RULE_LABELS.fake_site)}</dt><dd aria-hidden="true"></dd><dd class="long">High at once</dd></div>`;

smoothScroll();
await fonts('600 100px "Reem Kufi Variable"', '430 19px "Assistant Variable"');

let result: Result | null = null;
let onResult = () => {};
tester($('.try'), found => {
  result = found;
  const { name, does } = OUTCOME[found.level];
  $('.result').innerHTML = `<h3>${name}${found.automatic || found.level === 'none' ? '' : `, ${found.score} points`}</h3><p>${does}</p>${found.reasons.length ? `<ul>${found.reasons.map(({ label, points }) => `<li>${capital(label)}${points ? `, ${points}` : ''}</li>`).join('')}</ul>` : ''}`;
  onResult();
});
let onAlert: NonNullable<Parameters<typeof alertDesk>[1]> = () => {};
alertDesk($('.alert'), (state, before) => onAlert(state, before));

const camera = new THREE.PerspectiveCamera(30, 1, 1, 60);
camera.position.z = FAR;
const canvas = $<HTMLCanvasElement>('#sky');
const stage = createStage(canvas, camera, { shadows: true });
if (stage) scene(stage);

function scene(stage: NonNullable<ReturnType<typeof createStage>>) {
  const { scene } = stage;
  const key = new THREE.DirectionalLight('#fff', 2.5);
  key.position.set(-5, 8, 9);
  key.castShadow = true;
  key.shadow.mapSize.setScalar(small ? 1536 : 2560);
  key.shadow.bias = -.0006;
  key.shadow.normalBias = .02;
  scene.add(key, key.target, new THREE.HemisphereLight('#fff', '#8899cc', .75));

  const base = canvas.parentElement!;
  /** Where a box on the page is in the scene, and how big. */
  const spot = (element: HTMLElement) => {
    const box = element.getBoundingClientRect(), page = canvas.getBoundingClientRect();
    return { x: (box.left + box.width / 2 - page.width / 2) / UNIT, y: (page.top + page.height / 2 - box.top - box.height / 2) / UNIT, w: box.width / UNIT, h: box.height / UNIT };
  };
  type Spot = ReturnType<typeof spot>;
  const seen = ({ y, h }: Spot, spare = 1) => Math.abs(y) < stage.height / UNIT / 2 + h / 2 + spare;
  const fit = ({ w, h }: Spot) => Math.min(w / 8.1, h / 6.5);

  // Small paper stars that turn on their threads.
  const roll = dice(23);
  const specks = Array.from({ length: small ? 46 : 96 }, () => ({ u: roll(), v: roll(), x: 0, size: .035 + roll() ** 4 * .13, spin: roll() * 6, pace: .15 + roll() * .5, yellow: roll() > .6, shown: 1 }));
  const texts = all('.top a, h1, h2, h3, .lede p, .signs p, .signs dt, [data-tester], .result, .host li p, .keep p');
  const diamond = new THREE.BufferGeometry();
  const points = Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2, r = i % 2 ? .24 : 1; return [Math.sin(a) * r, Math.cos(a) * r * 1.25, 0]; });
  diamond.setAttribute('position', new THREE.Float32BufferAttribute(points.flatMap((point, i) => [0, 0, 0, ...points[(i + 1) % 8], ...point]), 3));
  const heaven = new THREE.InstancedMesh(diamond, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), specks.length);
  heaven.frustumCulled = false;
  specks.forEach((each, i) => heaven.setColorAt(i, new THREE.Color(each.yellow ? '#ffce1b' : '#c9d3fa')));
  scene.add(heaven);

  stage.onResize((width, height) => {
    const w = width / UNIT, h = height / UNIT;
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(h / 2 / FAR));
    camera.updateProjectionMatrix();
    Object.assign(key.shadow.camera, { left: -w / 2 - 1.5, right: w / 2 + 1.5, top: h / 2 + 3, bottom: -h / 2 - 3, near: 1, far: 32 });
    key.shadow.camera.updateProjectionMatrix();
    for (const each of specks) each.x = (each.u - .5) * (w + 1);
    ScrollTrigger.refresh();
  });

  // The star behind the last town. It grows until it is the sky.
  const burst = new THREE.Shape(Array.from({ length: 48 }, (_, i) => { const a = (i / 48) * Math.PI * 2, r = i % 2 ? .62 : i % 4 ? .8 : 1; return new THREE.Vector2(Math.sin(a) * r, Math.cos(a) * r); }));
  const dawn = new THREE.Mesh(new THREE.ShapeGeometry(burst), new THREE.MeshBasicMaterial({ color: '#ffce1b' }));
  scene.add(dawn);

  const guide = createStar(), ball = createStar();
  guide.grown.fill(1); guide.update();
  scene.add(guide.root, ball.root);
  const town = createTown(), flock = createFlock(innerWidth <= 900 ? 9 : 17);
  scene.add(town.root, flock.root);

  const angel = createAngel();
  const choir = all('[data-host]').map(element => ({ element, angel: createAngel(), beat: Math.random() * 6 }));
  scene.add(angel.root, ...choir.map(each => each.angel.root));
  const read = (text: string): Pose => { const [spread, lower, turn, tilt] = text.split(',').map(Number); return { spread, lower, turn, tilt }; };
  for (const each of choir) Object.assign(each.angel.pose, read(each.element.dataset.host!));

  // What a trumpet sounds like, cut from paper.
  const arc = new THREE.RingGeometry(.965, 1.035, 40, 1, Math.PI - .55, 1.1);
  const calls = Array.from({ length: 12 }, () => { const mesh = new THREE.Mesh(arc, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); mesh.visible = false; scene.add(mesh); return { mesh, from: angel, age: 9, wait: 0 }; });
  const bright = new THREE.Color('#ffe66e'), haze = new THREE.Color('#5670cf'), night = new THREE.Color('#0b1b52');
  const mouth = new THREE.Vector3(), aim = new THREE.Vector3();
  const sound = (from: typeof angel, after = 0) => { if (still) return; calls.filter(call => call.age > 1.6).slice(0, 3).forEach((call, i) => Object.assign(call, { from, age: 0, wait: after + i * .2 })); };

  // The angel's stops down the page. It flies to whichever one the reader is at.
  const stops = all('[data-angel]').map(element => ({ element, ...read(element.dataset.angel!) }));
  const trying = stops.find(({ element }) => element.closest('.try'))!;
  const now = { x: 0, y: 0, size: 1, beat: 0, speed: 0, intro: still ? 1 : 0 };
  let placed = false;

  onResult = () => {
    if (!result) return;
    const worry = result.automatic ? 1 : clamp(result.score / 80);
    // The angel in the star's section answers to the post: at rest for a harmless one, and calling for a bad one.
    trying.spread = worry;
    trying.lower = 60 * (1 - worry);
    const out = result.automatic ? RAYS : clamp(result.score / 100) * RAYS;
    gsap.killTweensOf(growth);
    if (still) { growth.forEach((ray, i) => { ray.at = clamp(out - i); }); stage.touch(); return; }
    gsap.to(growth, { at: (i: number) => clamp(out - i), duration: .8, ease: 'back.out(1.7)', stagger: .024 });
    if (result.level === 'high' && placed && seen(spot(trying.element), -2)) sound(angel, .7);
  };
  const growth = Array.from({ length: RAYS }, () => ({ at: 0 }));
  onResult();
  onAlert = (state, before) => {
    if (state === 'deleted') flock.chase(true);
    else if (before === 'deleted') { flock.chase(false); sound(angel, .5); }
    stage.touch();
  };

  const last = $('.last'), towns = all('[data-town]');
  const one = new THREE.Matrix4(), place = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3(), way = new THREE.Euler();

  stage.onFrame(({ dt, time }) => {
    // The canvas travels with the window, so that the scene never slides against the page.
    canvas.style.transform = `translateY(${clamp(scrollY, 0, Math.max(0, base.clientHeight - stage.height))}px)`;
    breeze.value = time;
    const tall = stage.height / UNIT, broad = stage.width / UNIT, narrow = stage.width <= 900;

    const words = texts.map(spot).filter(each => seen(each, 0));
    specks.forEach((each, i) => {
      const y = ((((each.v * (tall + 1) + scrollY * .0011 * (.6 + each.size * 5)) % (tall + 1)) + tall + 1) % (tall + 1)) - tall / 2 - .5;
      const a = each.spin + time * each.pace;
      // A star folds away while there are words in front of it.
      const covered = words.some(({ x: wx, y: wy, w, h }) => Math.abs(each.x - wx) < w / 2 + .12 && Math.abs(y - wy) < h / 2 + .12);
      each.shown = still ? Number(!covered) : ease(each.shown, Number(!covered), 9, dt);
      heaven.setMatrixAt(i, one.compose(place.set(each.x * 1.375, y * 1.375, -9), turn.setFromEuler(way.set(0, still ? .4 : a, 0)), size.setScalar(each.size * 1.4 * each.shown)));
    });
    heaven.instanceMatrix.needsUpdate = true;

    const start = spot($('[data-star]'));
    guide.root.visible = seen(start);
    guide.root.position.set(start.x, start.y, 0);
    guide.root.scale.setScalar(start.h / 4.2);
    guide.root.rotation.set(.35, time * .22 + .3, .1);

    const own = spot($('[data-ball]'));
    ball.root.visible = seen(own);
    if (ball.root.visible) {
      ball.root.position.set(own.x, own.y, -.6);
      ball.root.scale.setScalar(own.h / 4.3);
      ball.root.rotation.set(.3 - pointer.y * .16, time * .16 + pointer.x * .3 + .35, .08);
      growth.forEach(({ at }, i) => { ball.grown[i] = Math.max(0, at); });
      ball.update();
    }

    const home = towns.map(element => ({ ...spot(element), element })).find(each => seen(each, 1));
    town.root.visible = !!home;
    if (home) {
      // The town keeps its height, and the sides run past a narrow screen.
      const scale = Math.max(broad / town.width, home.h / 3.4);
      town.root.scale.setScalar(scale);
      // It sinks as the page scrolls on, as if the reader flew up and away from it.
      const left = (Math.max(0, innerHeight - home.element.getBoundingClientRect().bottom) / UNIT) * 1.9;
      // A narrow screen looks at the part with the church.
      town.root.position.set(-Math.min(3.4 * scale, (town.width * scale - broad) / 2), home.y - home.h / 2 - Number(home.element.dataset.town) * scale - left, -1);
    }

    // How far the last section has come up the window. The hill sinks out of its way.
    const top = last.getBoundingClientRect().top;
    const risen = Math.max(0, stage.height - top) / UNIT;
    const hill = spot($('[data-flock]'));
    hill.y -= risen * 2;
    flock.root.visible = seen(hill);
    if (flock.root.visible) {
      const scale = Math.max(broad / 15.5, narrow ? .62 : 0);
      flock.root.scale.setScalar(scale);
      flock.root.position.set(narrow ? .3 : 0, hill.y - hill.h / 2 + 1.05 * scale, -.5);
      flock.update(dt, time, still);
    }

    const day = clamp((stage.height * .98 - top) / (stage.height * .54));
    dawn.visible = day > .001;
    const reach = Math.hypot(broad, tall) * 1.9;
    dawn.position.set(broad * .12 * 1.3, mix(-tall * .42, -tall * .1, day) * 1.3, -7);
    dawn.scale.setScalar(Math.pow(day, 1.7) * reach);
    dawn.rotation.z = day * .5 + (still ? 0 : time * .02);
    last.style.setProperty('--day', THREE.MathUtils.smoothstep(day, .5, .8).toFixed(2));

    for (const each of choir) {
      const at = spot(each.element);
      const { root, pose } = each.angel;
      root.visible = seen(at);
      if (!root.visible) continue;
      each.beat += dt * (still ? 0 : .7 + pose.spread * .9);
      root.position.set(at.x, at.y + Math.sin(each.beat * .5) * .05, 0);
      root.scale.setScalar(fit(at));
      each.angel.update(each.beat, 0);
    }

    // Between two stops, the angel is as far along as the reader is.
    const boxes = stops.map(({ element }) => spot(element));
    let next = boxes.findIndex(({ y }) => y < 0);
    if (next < 0) next = boxes.length - 1;
    const from = Math.max(0, next - 1);
    const t = from === next ? 0 : THREE.MathUtils.smoothstep(boxes[from].y / (boxes[from].y - boxes[next].y), narrow ? .38 : .32, narrow ? .62 : .68);
    // On a narrow screen there is no room to pass the words, so it leaves the screen and comes back.
    const around = narrow ? Math.min(1, Math.sin(t * Math.PI) * 2) * broad * 1.25 : 0;
    const goal = { x: mix(boxes[from].x, boxes[next].x, t) + around, y: mix(boxes[from].y, boxes[next].y, t), size: mix(fit(boxes[from]), fit(boxes[next]), t) };
    const hold = (part: keyof Pose) => mix(stops[from][part], stops[next][part], t);
    const quick = still || !placed;
    const before = { x: now.x, y: now.y };
    now.x = quick ? goal.x : ease(now.x, goal.x, 5.5, dt);
    now.y = quick ? goal.y : ease(now.y, goal.y, 7, dt);
    now.size = quick ? goal.size : ease(now.size, goal.size, 5, dt);
    const vx = quick || !dt ? 0 : (now.x - before.x) / dt, vy = quick || !dt ? 0 : (now.y - before.y) / dt;
    now.speed = ease(now.speed, clamp(Math.hypot(vx, vy) / 14), 5, dt);
    now.beat += still ? 0 : dt * (1.5 + now.speed * 5 + (1 - now.intro) * 5);
    placed = true;
    const { pose, root } = angel, late = 1 - now.intro;
    const follow = (part: keyof Pose, to: number, pace: number) => { pose[part] = quick ? to : ease(pose[part], to, pace, dt); };
    follow('spread', hold('spread') * mix(.25, 1, now.intro), 4);
    follow('lower', hold('lower') + late * 62, 5);
    follow('turn', hold('turn'), 5);
    follow('tilt', hold('tilt') + clamp(vy * .035, -.32, .32) * (pose.turn > .5 ? -1 : 1) - late * .4, 4);
    root.position.set(now.x + late * 6.5, now.y + late * 3.6 + Math.sin(time * .9) * .06, .6);
    root.scale.setScalar(now.size * (1 - late * .25));
    angel.update(now.beat, now.speed + late * .8);
    // Daylight climbs the angel from the hem to the wing tips.
    const lightTo = now.y + now.size * mix(-3.6, 4, THREE.MathUtils.smoothstep(day, .3, .72));
    line.value = day > .3 ? (lightTo + tall / 2) * UNIT * stage.renderer.getPixelRatio() : 0;

    for (const call of calls) {
      if (call.wait > 0) { call.wait -= dt; call.mesh.visible = false; continue; }
      call.age += dt;
      const life = call.age / 1.5;
      call.mesh.visible = life < 1 && call.from.root.visible;
      if (!call.mesh.visible) continue;
      call.from.bell.getWorldPosition(mouth);
      call.from.bell.localToWorld(aim.set(-1, 0, 0)).sub(mouth);
      const scale = call.from.root.scale.x, out = 1 - (1 - life) ** 2;
      call.mesh.rotation.z = Math.atan2(aim.y, aim.x) - Math.PI;
      call.mesh.scale.setScalar(scale * (.45 + out * 1.5));
      const back = scale * (.45 + out * 1.5) * .82;
      call.mesh.position.copy(mouth).addScaledVector(aim.normalize(), scale * (.12 + out * 1.5) - back + scale * .4);
      // It fades by turning the color of the sky, not by going see-through.
      if (life < .5) call.mesh.material.color.copy(bright).lerp(haze, life * 2); else call.mesh.material.color.copy(haze).lerp(night, life * 2 - 1);
      call.mesh.position.z = -1;
    }
  });

  if (still) {
    for (const event of ['scroll', 'resize']) addEventListener(event, () => stage.touch(), { passive: true });
    return;
  }
  gsap.to(now, { intro: 1, duration: 2.1, ease: 'power3.out', delay: .1 });
  sound(angel, 1.7);
  for (const item of all('.host li')) {
    const own = choir.filter(({ element }) => item.contains(element)).map(each => each.angel);
    if (item.querySelector('[data-angel]')) own.push(angel);
    const call = () => own.filter(({ pose }) => pose.lower < 20).forEach((each, i) => sound(each, i * .14));
    ScrollTrigger.create({ trigger: item, start: 'top 45%', onEnter: call });
    item.addEventListener('pointerenter', call);
  }
}

if (!still) {
  // The title unfolds like a card.
  const title = new SplitText('h1', { type: 'chars', aria: 'auto' });
  gsap.from(title.chars, { rotationY: -92, transformOrigin: '0% 50%', transformPerspective: 900, duration: .9, stagger: .06, ease: 'power3.out', delay: .15 });
  gsap.from('.signs .ray', { scaleX: 0, duration: .8, ease: 'power3.out', stagger: .07, scrollTrigger: { trigger: '.signs dl', start: 'top 78%' } });
}
ready();
