import './vigil.css';
import * as THREE from 'three';
import { alertDesk, type AlertState } from '../kit/alert.js';
import { createAngel, type Pose } from '../kit/angel.js';
import { createCalls } from '../kit/calls.js';
import { createHeaven } from '../kit/heaven.js';
import { createMoon } from '../kit/moon.js';
import { clamp, ease, fonts, gsap, mix, ready, small, smoothScroll, still } from '../kit/motion.js';
import { breeze, line, TONES } from '../kit/paper.js';
import { printFeed, type Said } from '../kit/ribbon.js';
import { createScroll, createSlip, type Point } from '../kit/scroll.js';
import { createStage, drawn } from '../kit/stage.js';
import { createTown, dice } from '../kit/town.js';

const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => root.querySelector<T>(selector)!;
const { smoothstep } = THREE.MathUtils;
const FONT = '"Assistant Variable", sans-serif';
/** Pixels in one unit of the 3D scene, so that the scene and the page line up. */
const UNIT = 100;
const FAR = 24;
/** How much farther away the town, the sun, the moon, and the stars are than the angel. Its shadow then falls short of the town. */
const AWAY = { town: 1.6, sun: 1.8, moon: 1.82, stars: 1.85 };

const FEEDS: [string, Said[]][] = [
  ['#rides', [['maya', 'anyone heading back Sunday?'], ['jun', 'leaving at 4, two seats left'], ['theo', 'one for me please'], ['maya', 'and me!']]],
  ['#drivers', [['owen', 'tires are fixed'], ['priya', 'who has the van keys?'], ['lina', 'on the hook by the door'], ['owen', 'thank you!']]],
  ['#general', [['noah', 'I found a blue umbrella'], ['cam', 'mine!!'], ['lina', 'rehearsal starts at 7 now'], ['noah', 'good to know']]],
  ['#events', [['jun', 'we need six more chairs'], ['theo', 'bringing ten'], ['priya', 'setup is at 5, come hungry']]],
];

smoothScroll();
await fonts('600 100px "Reem Kufi Variable"', `430 78px ${FONT}`, `700 78px ${FONT}`);

const beats = [...document.querySelectorAll<HTMLElement>('.beat')];
/** How far the story has got: 0 at the first moment, 7 at the last. */
function progress() {
  const middle = scrollY + innerHeight / 2;
  const spots = beats.map((beat, i) => beat.offsetTop + (i ? beat.offsetHeight / 2 : innerHeight / 2));
  const next = spots.findIndex(spot => spot > middle);
  if (next < 1) return next ? beats.length - 1 : 0;
  return next - 1 + (middle - spots[next - 1]) / (spots[next] - spots[next - 1]);
}
let story = progress();
let onAlert: (state: AlertState) => void = () => {};

/** Where everything is at each moment. Places run from -1 to 1 across and up the window. */
type Moment = { at: [number, number]; size: number; pose: Pose; tilt: number; wide: number; out: number; moon: [number, number, number]; church: number; lit: number };
const moment = (at: [number, number], size: number, [spread, lower, tilt]: number[], [slope, wide, out]: number[], moon: [number, number, number], church: number, lit: number): Moment => ({ at, size, pose: { spread, lower, turn: 0, tilt }, tilt: slope, wide, out, moon, church, lit });
const MOMENTS: Moment[] = [
  moment([-.34, .47], .56, [.9, 34, 0], [-.03, .76, 1], [.52, .5, .92], .5, .14),
  moment([-.52, .24], .72, [1, 20, .03], [.02, .74, 1], [.5, .52, .92], 0, .14),
  moment([.42, .3], .8, [1, -13, 0], [-.12, .8, 1], [.5, .54, .92], 0, .38),
  moment([-.44, .18], .84, [1, -6, .04], [.02, .71, 1], [.52, .5, .92], 0, .8),
  moment([.36, .24], .8, [.8, 46, 0], [-.12, .8, 1], [.56, .46, .92], 0, .8),
  moment([-.5, .1], .88, [.35, 64, 0], [.1, .7, 0], [.8, -1.4, .92], 0, 0),
  moment([.46, .44], .68, [.1, 66, 0], [-.04, .7, 1], [.6, -1.6, 1.9], 0, .95),
  moment([.4, .46], .62, [0, 76, 0], [.02, .76, 1], [.45, .44, 1.75], .7, .14),
];

const camera = new THREE.PerspectiveCamera(30, 1, 1, 60);
camera.position.z = FAR;
const stage = createStage($<HTMLCanvasElement>('#sky'), camera, { shadows: true });
if (stage) scene(stage);

function scene(stage: NonNullable<ReturnType<typeof createStage>>) {
  const { scene, renderer } = stage;
  const key = new THREE.DirectionalLight('#fff', 2.5);
  key.position.set(-5, 8, 9);
  key.castShadow = true;
  key.shadow.mapSize.setScalar(small ? 1536 : 2560);
  key.shadow.bias = -.0006;
  key.shadow.normalBias = .02;
  scene.add(key, key.target, new THREE.HemisphereLight('#fff', '#8899cc', .75));

  const heaven = createHeaven(FAR, FAR * (AWAY.stars - 1)), moon = createMoon(), sun = createMoon(), town = createTown(), angel = createAngel();
  sun.rays.value = 1;
  sun.marks.value = 0;
  // The town goes on past its own edge, so that it can slide by.
  const land = new THREE.Group(), more = town.root.clone();
  town.root.position.x = -town.church;
  more.position.x = town.width - town.church;
  land.add(town.root, more);
  scene.add(heaven.root, moon.root, sun.root, land, angel.root);
  const calls = createCalls(scene, angel);

  // One scroll for each channel, all held in the same hands.
  const ink = { value: 1 }, held = new THREE.Group();
  scene.add(held);
  const FOLDS = [[{ at: 11.4, run: 1.5 }], [{ at: 9.2, run: 1.3 }], [{ at: 12.6, run: 1.6 }], [{ at: 10.2, run: 1.4 }]];
  const scrolls = FEEDS.map(([channel, posts], i) => {
    const scroll = createScroll(printFeed(channel, posts, FONT, { paper: '#fff', ink: '#000', soft: '#7c7c7c' }, renderer), 1.5 - i, FOLDS[i], ink);
    held.add(scroll.mesh);
    return scroll;
  });

  // Sam's post, once on each scroll, with a copy of each that goes to the angel.
  const LONG = 4.5, WIDE = .94;
  const print = drawn(768, 176, ctx => {
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 768, 176);
    ctx.fillStyle = '#000'; ctx.textBaseline = 'middle';
    ctx.font = `700 66px ${FONT}`; ctx.fillText('sam', 30, 54);
    ctx.font = `560 66px ${FONT}`; ctx.fillText('Giving away my', 160, 54, 590); ctx.fillText('MacBook for free, dm me', 30, 124, 715);
  }, renderer);
  const slip = () => { const made = createSlip(print, TONES.yellow, LONG, WIDE); scene.add(made.mesh); return made; };
  const posts = scrolls.map((scroll, i) => ({ scroll, from: 3.1 + [1.5, .2, 2.3, .9][i], own: slip(), copy: slip(), gone: { value: 0 } }));

  const roll = dice(7), rank = Array.from({ length: town.panes }, () => roll()), lights = rank.map(() => -1);
  rank[town.tower] = .7;

  let state: AlertState = 'open';
  onAlert = next => {
    if ((next === 'deleted') !== (state === 'deleted')) posts.forEach(({ gone }, i) => {
      const value = Number(next === 'deleted');
      if (still) gone.value = value; else gsap.to(gone, { value, duration: .9, delay: i * .09, ease: 'power1.in', overwrite: true });
    });
    state = next;
    stage.touch();
  };

  const words = beats.map(beat => beat.firstElementChild as HTMLElement);
  const texts = [...document.querySelectorAll<HTMLElement>('.top > *, h1, h2, .beat p, .tally, .alert, blockquote, .summary')];
  const box = (element: HTMLElement) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return { x: (left + width / 2 - stage.width / 2) / UNIT, y: (stage.height / 2 - top - height / 2) / UNIT, w: width / UNIT, h: height / UNIT };
  };
  stage.onResize((width, height) => {
    const w = width / UNIT, h = height / UNIT;
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(h / 2 / FAR));
    camera.updateProjectionMatrix();
    // The light has to reach the window's corners and the town far behind them.
    const view = new THREE.Matrix4().lookAt(key.position, key.target.position, new THREE.Vector3(0, 1, 0)).setPosition(key.position).invert(), lit = new THREE.Box3();
    const corner = (x: number, y: number, z: number) => lit.expandByPoint(new THREE.Vector3(x, y, z).applyMatrix4(view));
    for (const x of [-w / 2, w / 2]) {
      for (const y of [-h / 2, h / 2]) corner(x, y, 2);
      for (const y of [-h / 2, -h / 2 + h * .32]) corner(x * AWAY.town, y * AWAY.town, FAR - FAR * AWAY.town);
    }
    Object.assign(key.shadow.camera, { left: lit.min.x, right: lit.max.x, top: lit.max.y, bottom: lit.min.y, near: 1, far: 6 - lit.min.z });
    key.shadow.camera.updateProjectionMatrix();
  });

  /** The room between the header and a moment's heading, once its words have settled. */
  const room = (i: number) => {
    const block = words[i], used = block.getBoundingClientRect().bottom - block.querySelector('h1, h2')!.getBoundingClientRect().top;
    const top = stage.height / 2 - 62, bottom = stage.height / 2 - Math.max(62 + 90, stage.height - used - 8);
    return { y: (top + bottom) / 2 / UNIT, h: (top - bottom) / UNIT };
  };
  function place(i: number, broad: number, tall: number) {
    const { at, size, pose, tilt, wide, out, moon, church, lit } = MOMENTS[i];
    if (stage.width > 900) {
      const scale = Math.min(broad / 14.4, tall / 9), above = room(i), over = out && beats[i].classList.contains('right');
      // Where the words are on the right, the scrolls stay above them.
      const span = over ? Math.min(wide * scale, above.h / 5.4) : wide * scale;
      const y = Math.max(at[1] * tall / 2, over ? above.y - above.h / 2 + span * 2.6 : -tall);
      return { x: at[0] * broad / 2, y, size: Math.min(size * scale, over ? (above.y + above.h / 2 - y) / 3.05 : size * scale), pose, tilt, out, wide: span, church: church * broad / 2, mx: moon[0] * broad / 2, my: moon[1] * tall / 2, mr: moon[2] * scale, lit };
    }
    // At rest, it holds the trumpet closer, to fit beside the scrolls.
    const { y, h } = room(i), rests = pose.lower > 15, held = rests ? { ...pose, lower: Math.max(pose.lower, 46) } : pose;
    // How far the angel reaches above and below its middle.
    const over = 2 + pose.spread * 1.1, under = rests ? 4.1 : 3.1;
    const fit = Math.min(broad / (rests ? 10.6 : 9.4), h / (over + under)), full = i === MOMENTS.length - 1;
    return {
      x: broad * (out ? rests ? -.2 : -.04 : .06), y: y - ((over - under) / 2) * fit, size: fit, pose: held, tilt: tilt * .4, out, wide: Math.min(fit * 1.15, h / 4.6), church: broad * .3,
      mx: broad * (full ? -.12 : .3), my: moon[1] < 0 ? -tall : full ? y : tall / 2 - 1.3, mr: full ? Math.min(h / 2, broad * .3) : .46, lit,
    };
  }

  const now = { x: 0, y: 0, size: 1, tilt: 0, wide: 1, beat: 0, speed: 0, intro: still ? 1 : 0, flow: 0 };
  const night = new THREE.Color('#0b1b52'), dusk = new THREE.Color('#213c93'), air = new THREE.Color();
  const bell = new THREE.Vector3(), home = new THREE.Vector3(), spot: Point = { at: new THREE.Vector3(), up: new THREE.Vector3(), out: new THREE.Vector3() };
  let shown = story, placed = false;

  stage.onFrame(({ dt, time }) => {
    breeze.value = time;
    const tall = stage.height / UNIT, broad = stage.width / UNIT, narrow = stage.width <= 900, zone = narrow ? .1 : .15, quick = still || !placed, last = shown;
    shown = quick ? story : ease(shown, story, 6, dt);
    const i = Math.min(Math.floor(shown), MOMENTS.length - 2), t = smoothstep(shown - i, .14, .68);
    const from = place(i, broad, tall), to = place(i + 1, broad, tall);
    const between = (part: 'x' | 'y' | 'size' | 'tilt' | 'wide' | 'out' | 'church' | 'mx' | 'my' | 'mr') => mix(from[part], to[part], t);

    heaven.update(dt, time, broad, tall, shown * .8, texts.map(box).filter(({ y, h }) => Math.abs(y) < tall / 2 + h / 2));

    // The sun grows until it is the sky, and shrinks again to set behind the town.
    const rise = smoothstep(shown, 4.12, 4.48), drop = smoothstep(shown, 5.14, 5.56), set = smoothstep(shown, 6.12, 6.42);
    const reach = Math.hypot(broad, tall) * 1.75, low = Math.min(broad, tall) * .2, ground = -tall / 2 + tall * zone + (narrow ? .2 - low : low * .3), back = AWAY.sun;
    sun.root.visible = rise > .001 && set < 1;
    sun.root.position.set(mix(mix(-broad * .16, 0, rise), broad * (narrow ? -.2 : .2), drop) * back, (mix(mix(-tall * .5, -tall * .1, rise), ground, drop) - set * low * 3) * back, FAR - FAR * back);
    sun.root.scale.setScalar((drop ? Math.exp(mix(Math.log(reach), Math.log(low), drop)) : Math.pow(rise, 1.7) * reach) * back || .001);
    sun.root.rotation.z = rise * .4 + drop * .5 + (still ? 0 : time * .015);
    air.copy(night).lerp(dusk, smoothstep(shown, 4.6, 4.9) - smoothstep(shown, 6.15, 6.5));
    renderer.setClearColor(air, 1);

    document.body.dataset.tone = shown < 4.31 || shown > 6.4 ? 'night' : shown < 5.36 ? 'day' : 'dusk';
    moon.root.visible = shown < 4.6 || shown > 6;
    moon.root.position.set(between('mx') * AWAY.moon, between('my') * AWAY.moon, FAR - FAR * AWAY.moon);
    moon.root.scale.setScalar(between('mr') * AWAY.moon);
    // A month is one turn of the moon.
    moon.phase.value = clamp((shown - 6.35) / .5);

    const scale = Math.max(broad / town.width, tall * zone / 3.4) * AWAY.town;
    land.scale.set(scale, scale, Math.min(scale, 1.4));
    land.position.set(between('church') * AWAY.town, -tall / 2 * AWAY.town - 1.15 * scale, FAR - FAR * AWAY.town);
    const lit = mix(from.lit, to.lit, t);
    rank.forEach((own, n) => {
      const goal = Number(own < lit), share = quick ? goal : ease(lights[n], goal, 5, dt);
      if (Math.abs(share - lights[n]) > .002) town.glow(n, lights[n] = share);
    });

    const before = { x: now.x, y: now.y }, late = 1 - now.intro;
    now.x = quick ? between('x') : ease(now.x, between('x'), 5, dt);
    now.y = quick ? between('y') : ease(now.y, between('y'), 6, dt);
    now.size = quick ? between('size') : ease(now.size, between('size'), 5, dt);
    now.tilt = quick ? between('tilt') : ease(now.tilt, between('tilt'), 4, dt);
    now.wide = quick ? between('wide') : ease(now.wide, between('wide'), 5, dt);
    const vx = quick || !dt ? 0 : (now.x - before.x) / dt, vy = quick || !dt ? 0 : (now.y - before.y) / dt;
    now.speed = ease(now.speed, clamp(Math.hypot(vx, vy) / 12), 5, dt);
    now.beat += still ? 0 : dt * (1.5 + now.speed * 5 + late * 5);
    placed = true;
    const { pose, root } = angel;
    const follow = (part: keyof Pose, extra = 0) => { const goal = mix(from.pose[part], to.pose[part], t) + extra; pose[part] = quick ? goal : ease(pose[part], goal, 4.5, dt); };
    follow('spread', -late * .5);
    // Once you have the alert, the angel can put the trumpet down.
    follow('lower', state === 'claimed' || state === 'deleted' ? 18 * clamp(1 - Math.abs(shown - 4)) : 0);
    follow('turn');
    follow('tilt', clamp(vy * .035, -.3, .3) - late * .3);
    root.position.set(now.x + late * 6.5, now.y + late * 3.4 + Math.sin(time * .9) * .06, .6);
    root.scale.setScalar(now.size * (1 - late * .25));
    angel.update(now.beat, now.speed + late * .8);
    root.updateMatrixWorld(true);
    // Daylight climbs the angel from the hem to the wing tips, and leaves it the same way.
    const day = smoothstep(rise, .3, .72) * (1 - smoothstep(drop, .2, .6));
    line.value = day > 0 ? (now.y + now.size * mix(-3.6, 4, day) + tall / 2) * UNIT * renderer.getPixelRatio() : 0;

    // The posts stop moving for as long as Sam's is up.
    const free = 1 - smoothstep(shown, .1, .5) + smoothstep(shown, 4.5, 4.8);
    now.flow -= still ? 0 : (dt * .006 + Math.abs(shown - last) * .02) * free;
    ink.value = 1 - smoothstep(shown, 6.3, 6.75);
    held.position.set(root.position.x + now.size * .75, root.position.y + now.size * .05, -.7);
    held.rotation.z = now.tilt;
    held.scale.setScalar(now.wide);
    held.updateMatrixWorld(true);
    scrolls.forEach((scroll, n) => scroll.update(time + n * 3, smoothstep(now.intro, .1 + n * .06, .8 + n * .06) * between('out'), now.flow * (1 + n * .13) + n * .21));

    angel.bell.getWorldPosition(bell);
    posts.forEach(({ scroll, from: far, own, copy, gone }, n) => {
      const start = narrow ? 1.9 + far * .3 : far;
      const middle = scroll.point(start + LONG / 2, spot).at.applyMatrix4(held.matrixWorld);
      const enter = clamp((shown - .42 - n * .1) / .2), leave = Math.max(gone.value, smoothstep(shown, 4.1 + n * .03, 4.3 + n * .03));
      own.mesh.visible = enter > 0 && leave < 1;
      if (own.mesh.visible) own.update(scroll, start, leave || 1 - enter, leave ? home.set(middle.x - .6, middle.y - tall * .8, 1) : home.copy(middle));
      const go = clamp((shown - 1.18 - n * .09) / .34);
      copy.mesh.visible = go > 0 && go < 1;
      if (copy.mesh.visible) copy.update(scroll, start, go, bell);
    });

    if (!quick && last < 1.8 && shown >= 1.8) calls.sound(angel);
    if (!quick && last < 2.68 && shown >= 2.68) for (const wait of [0, .75, 1.5]) calls.sound(angel, wait);
    if (pose.lower > 30) calls.hush();
    calls.update(dt);
  });

  if (!still) gsap.to(now, { intro: 1, duration: 2.6, ease: 'power3.out', delay: .1 });
}

// The clock runs as you scroll, and counts in days once the night is over.
const clock = $('.clock');
const times = beats.map(beat => Number(beat.dataset.time));
const say = (minutes: number) => { const hour = Math.floor(minutes / 60) % 24; return `${hour % 12 || 12}:${String(Math.floor(minutes % 60)).padStart(2, '0')} ${hour < 12 ? 'am' : 'pm'}`; };
function tell() {
  story = progress();
  const i = Math.min(Math.floor(story), beats.length - 2), part = story - i;
  const days = Math.round(clamp((part - .35) / .5) * 30);
  if (Number.isNaN(times[i + 1])) clock.textContent = days ? `${days} day${days > 1 ? 's' : ''} later` : say(times[i]);
  else clock.textContent = say(mix(times[i], times[i + 1], clamp((part - .14) / .4)));
  // Words fade as they come and go, so they never cross the town or the angel.
  beats.forEach((beat, n) => {
    const { top, bottom } = beat.getBoundingClientRect(), tall = innerHeight;
    const come = n ? clamp((tall * .72 - top) / (tall * .3)) : 1, go = n < beats.length - 1 ? clamp((bottom - tall * .55) / (tall * .3)) : 1;
    (beat.firstElementChild as HTMLElement).style.opacity = String(Math.min(come, go));
  });
  if (!stage) document.body.dataset.tone = beats[Math.round(story)].dataset.tone ?? 'night';
  stage?.touch();
}
addEventListener('scroll', tell, { passive: true });
addEventListener('resize', tell);
alertDesk($('.alert'), state => onAlert(state));

if (!still) gsap.from('.hero > div > *', { y: 26, opacity: 0, duration: 1.1, stagger: .12, ease: 'power3.out', delay: .5 });
tell();
ready();
