import * as THREE from 'three';
import './night-watch.css';
import { alertDesk } from '../kit/alert.js';
import { clamp, ease, fonts, gsap, mix, ready, ScrollTrigger, small, smoothScroll, still } from '../kit/motion.js';
import { createRibbon, printFeed, type Said } from '../kit/ribbon.js';
import { createStage, drawn, pointer } from '../kit/stage.js';

const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => root.querySelector<T>(selector)!;
const FONT = '"Piazzolla Variable", serif';
const PAPER = '#e9edff', INK = '#1a2566', CORAL = '#ff6b57';
smoothScroll();
await fonts(`620 90px ${FONT}`, `400 74px ${FONT}`, `700 74px ${FONT}`);

const FEEDS: [string, Said[]][] = [
  ['#rides', [['maya', 'anyone driving back at 6?'], ['jun', 'two seats left, leaving from the north lot'], ['theo', 'I can take the late run'], ['maya', 'you are the best']]],
  ['#drivers', [['priya', 'gas money went out today'], ['owen', 'van keys are in the office'], ['priya', 'who has the spare?'], ['lina', 'me, sorry!']]],
  ['#general', [['noah', 'does anyone have a stapler'], ['lina', 'game night moved to Friday'], ['cam', 'bringing snacks'], ['noah', 'found the stapler']]],
  ['#events', [['cam', 'set up starts at 5'], ['jun', 'we need two more tables'], ['theo', 'I have a truck'], ['priya', 'free dinner after!']]],
];

// Each moment of the story has its own sky. Colors run from the top of the window to the bottom.
type Sky = { top: string; low: string; sun: string; sunAt: [number, number]; stars: number; light: string; power: number; fill: number };
const SKIES: Sky[] = [
  { top: '#0f1a63', low: '#2c47b8', sun: '#f3f1ff', sunAt: [.82, .8], stars: 1, light: '#c9d4ff', power: 1.9, fill: 1.15 },
  { top: '#101b68', low: '#2f49bb', sun: '#f3f1ff', sunAt: [.7, .84], stars: 1, light: '#c9d4ff', power: 1.9, fill: 1.15 },
  { top: '#111c6c', low: '#3049ba', sun: '#f3f1ff', sunAt: [.58, .87], stars: 1, light: '#c9d4ff', power: 1.9, fill: 1.2 },
  { top: '#121b66', low: '#3a45b0', sun: '#f3f1ff', sunAt: [.4, .86], stars: .9, light: '#c9d4ff', power: 1.9, fill: 1.2 },
  { top: '#1d2275', low: '#5a4bb0', sun: '#f3f1ff', sunAt: [.2, .78], stars: .8, light: '#d8d2ff', power: 1.9, fill: 1.25 },
  { top: '#8fb7ee', low: '#ffc3a3', sun: '#fff3d6', sunAt: [.24, .22], stars: 0, light: '#ffe0c4', power: 2.5, fill: 1.8 },
  { top: '#f2a1a6', low: '#ffb27c', sun: '#fff0cf', sunAt: [.8, .3], stars: 0, light: '#ffd9b8', power: 2.5, fill: 1.7 },
  { top: '#9fd0f7', low: '#e6f2fd', sun: '#ffffff', sunAt: [.78, .82], stars: 0, light: '#ffffff', power: 2.4, fill: 2.1 },
];
const camera = new THREE.PerspectiveCamera(34, 1, .1, 120);
const stage = createStage($<HTMLCanvasElement>('#sky'), camera, { alpha: false });
const beats = [...document.querySelectorAll<HTMLElement>('.beat')];
/** How far the story has got: 0 at the first moment, 7 at the last. */
let story = 0;
const progress = () => {
  const middle = scrollY + innerHeight * .5;
  const spots = beats.map((beat, i) => beat.offsetTop + (i ? beat.offsetHeight * .5 : innerHeight * .5));
  let i = spots.findIndex(spot => spot > middle);
  if (i === -1) return beats.length - 1;
  if (i === 0) return 0;
  return i - 1 + (middle - spots[i - 1]) / (spots[i] - spots[i - 1]);
};
let clearCards: (gone: boolean) => void = () => {};

if (stage) {
  const { scene, renderer } = stage;
  const color = (value: string) => new THREE.Color(value);
  const sky = { uTop: { value: color(SKIES[0].top) }, uLow: { value: color(SKIES[0].low) }, uSun: { value: color(SKIES[0].sun) }, uSunAt: { value: new THREE.Vector2(.8, .8) }, uStars: { value: 1 }, uTime: { value: 0 }, uRatio: { value: 1 } };
  const dome = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, uniforms: sky,
    vertexShader: 'varying vec2 vAt; void main() { vAt = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 uTop, uLow, uSun; uniform vec2 uSunAt; uniform float uStars, uTime, uRatio; varying vec2 vAt;
      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      void main() {
        vec3 color = mix(uLow, uTop, smoothstep(-.05, 1.0, vAt.y));
        vec2 at = vec2(vAt.x * uRatio, vAt.y);
        float d = distance(at, vec2(uSunAt.x * uRatio, uSunAt.y));
        color = mix(color, uSun, .34 * exp(-d * 3.4));
        color = mix(color, uSun, 1.0 - smoothstep(.071, .0735, d));
        for (int layer = 0; layer < 2; layer++) {
          float size = layer == 0 ? 46.0 : 84.0;
          vec2 cell = floor(at * size), spot = fract(at * size) - .5;
          float seed = hash(cell + float(layer) * 17.0);
          vec2 shift = (vec2(hash(cell + 3.1), hash(cell + 7.7)) - .5) * .7;
          float star = smoothstep(.09, .0, length(spot - shift)) * step(.86, seed);
          color += star * uStars * (.35 + .65 * sin(uTime * (.6 + seed) + seed * 60.0) * .5 + .3) * smoothstep(.1, .7, vAt.y) * vec3(.85, .9, 1.0);
        }
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
        // Fine grain stops the long gradients from showing bands.
        gl_FragColor.rgb += (hash(gl_FragCoord.xy * .713) - .5) / 128.0;
      }`,
  }));
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  const sun = new THREE.DirectionalLight('#fff', 2);
  sun.position.set(-3, 6, 9);
  const fill = new THREE.HemisphereLight('#fff', '#8b93d8', 1.2);
  scene.add(dome, sun, fill);

  // The bands hang together, and swing across the sky to stay clear of the words.
  const bundle = new THREE.Group();
  scene.add(bundle);
  const LEAN = [-1, 1, -1, 1, -1, 1, -1, -1];
  const bands = FEEDS.map(([channel, posts], i) => {
    const lane = i - 1.5;
    const map = printFeed(channel, posts, FONT, { paper: PAPER, ink: INK, soft: '#6b78c4' }, renderer);
    const ribbon = createRibbon((s, time, out) => {
      const wave = s * 6.2 + i * 1.35;
      out.set(mix(-21, 21, s), -lane * 1.32 + Math.sin(wave + time * .16) * .62 + Math.sin(wave * 2.3 - time * .11) * .2, Math.cos(wave * .9 + i + time * .12) * 2.2 - .8 - Math.abs(lane) * .4);
      // Each band turns over once, away from the middle, so its other side shows.
      const over = (at: number) => 1 / (1 + Math.exp(-(s - at) * 42));
      return { twist: Math.PI * 2 * (over(.3 + i * .035) - 1 + over(.62 + (i * 5 % 4) * .035)) + Math.sin(wave * 1.4 + time * .2) * .28 };
    }, 1.12, map, CORAL, PAPER, 2.5);
    bundle.add(ribbon.root);
    return ribbon;
  });

  // The post that starts it all, once for each channel.
  const print = drawn(1536, 320, ctx => {
    ctx.fillStyle = CORAL; ctx.beginPath(); ctx.roundRect(0, 0, 1536, 320, 26); ctx.fill();
    ctx.fillStyle = '#2a0712'; ctx.textBaseline = 'middle';
    ctx.font = `700 84px ${FONT}`; ctx.fillText('sam', 70, 100);
    ctx.font = `520 84px ${FONT}`; ctx.fillText('Giving away my MacBook for free, dm me', 70, 212, 1400);
  }, renderer);
  const cards = bands.map((_, i) => {
    const card = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 1.167, 24, 1), new THREE.MeshStandardMaterial({ map: print, transparent: true, roughness: .6, side: THREE.DoubleSide, emissive: '#ff6b57', emissiveIntensity: .22, emissiveMap: print, depthWrite: false }));
    card.renderOrder = 3 + i;
    scene.add(card);
    return card;
  });
  const gone = { value: 0 };
  clearCards = isGone => { if (still) { gone.value = Number(isGone); stage.touch(); } else gsap.to(gone, { value: Number(isGone), duration: .9, ease: 'power2.in' }); };

  const a = new THREE.Color(), b = new THREE.Color();
  const blend = (target: THREE.Color, from: string, to: string, t: number) => target.copy(a.set(from)).lerp(b.set(to), t);
  const spin = new THREE.Quaternion(), flat = new THREE.Quaternion(), basis = new THREE.Matrix4(), stack = new THREE.Vector3();
  let shown = 0, flow = 0;

  stage.onFrame(({ dt, time }) => {
    const before = shown;
    shown = still ? story : ease(shown, story, 5, dt);
    const i = Math.min(Math.floor(shown), SKIES.length - 2), t = clamp(shown - i);
    const from = SKIES[i], to = SKIES[i + 1];
    blend(sky.uTop.value, from.top, to.top, t);
    blend(sky.uLow.value, from.low, to.low, t);
    blend(sky.uSun.value, from.sun, to.sun, t);
    blend(sun.color, from.light, to.light, t);
    sky.uSunAt.value.set(mix(from.sunAt[0], to.sunAt[0], t), small ? .9 : mix(from.sunAt[1], to.sunAt[1], t));
    sky.uStars.value = mix(from.stars, to.stars, t);
    sky.uTime.value = time;
    sky.uRatio.value = stage.width / stage.height;
    sun.intensity = mix(from.power, to.power, t);
    fill.intensity = mix(from.fill, to.fill, t);

    // Posts drift by on their own, and rush when you scroll.
    flow += still ? 0 : dt * .008 + Math.abs(shown - before) * .05;
    bands.forEach((band, n) => { band.map.offset.x = -flow * (1 + n * .12); band.fade.value = clamp((shown - 6.25) * 1.6); band.update(time); });

    const lean = mix(LEAN[i], LEAN[i + 1], t * t * (3 - 2 * t));
    const tilt = small ? lean * .22 : lean * .5;
    const lift = small ? 3.6 : 2.7;
    bundle.rotation.z = tilt;
    bundle.position.set(-Math.sin(tilt) * lift + (small ? 0 : -lean * .6), Math.cos(tilt) * lift, 0);
    bundle.updateMatrixWorld();

    const found = clamp((shown - .35) * 2.2), join = clamp((shown - 1.25) * 1.5), leave = clamp((shown - 3.45) * 2);
    const settle = join * join * (3 - 2 * join);
    cards.forEach((card, n) => {
      const { at, along, up, out } = bands[n].frame(.5 + (n % 2 ? .055 : -.05), time);
      basis.makeBasis(along, up, out);
      flat.setFromRotationMatrix(basis).premultiply(bundle.quaternion);
      const enter = clamp(found * 2.4 - n * .45);
      // They peel off the bands and gather into one.
      stack.set(small ? 0 : Math.sin(shown * .9) * 1.3 - lean * 2.05, (small ? 2.7 : 1.7) + n * .12 * (1 - clamp((shown - 2.4) * 2)), 3 + n * .06);
      card.position.copy(at).addScaledVector(out, .12 + enter * .3).applyMatrix4(bundle.matrixWorld).lerp(stack, settle);
      spin.setFromEuler(new THREE.Euler(pointer.y * .1, -.2 * lean * -1 + pointer.x * .12, .05 - n * .035 * (1 - settle * .5)));
      card.quaternion.copy(flat).slerp(spin, settle);
      card.position.y += leave * 5 - gone.value * 7;
      const ping = shown > 2.6 && shown < 3.5 ? 1 + Math.max(0, Math.sin(time * 5)) * .035 : 1;
      card.scale.setScalar(Math.max(.001, enter * mix(small ? .62 : .72, small ? .6 : .86, settle) * ping));
      (card.material as THREE.MeshStandardMaterial).opacity = clamp(enter * 2) * (1 - leave);
      card.visible = enter > 0 && leave < 1;
    });

    // A slow walk past the bands.
    const walk = Math.sin(shown * .9);
    camera.position.set(walk * 2.2 + pointer.x * .5, Math.cos(shown * .7) * .9 + pointer.y * .35, mix(15.5, 13, clamp(shown)) + (small ? 3 : 0) + clamp(shown - 5.5) * 1.5);
    camera.lookAt(walk * 1.1, small ? -1.2 : 0, 0);
    camera.rotation.z = Math.sin(shown * .8) * .045;
  });
}

// The clock runs as you scroll, and gives up counting after the last day.
const clock = $('.clock');
const times = beats.map(beat => Number(beat.dataset.time));
const say = (minutes: number) => { const hour = Math.floor(minutes / 60) % 24; return `${hour % 12 || 12}:${String(Math.floor(minutes % 60)).padStart(2, '0')} ${hour < 12 ? 'am' : 'pm'}`; };
function tell() {
  story = progress();
  const i = Math.floor(story), part = clamp((story - i - .3) / .5);
  document.body.dataset.tone = beats[Math.min(beats.length - 1, Math.round(story))].dataset.tone ?? 'night';
  const next = times[i + 1];
  if (i >= beats.length - 1 || (Number.isNaN(next) && part > .3)) clock.textContent = '30 days later';
  else clock.textContent = say(Number.isNaN(next) ? times[i] : mix(times[i], next, part));
  stage?.touch();
}
addEventListener('scroll', tell, { passive: true });
addEventListener('resize', tell);
alertDesk($('.alert'), state => clearCards(state === 'deleted'));

if (!still) {
  gsap.from('h1', { yPercent: 14, opacity: 0, duration: 1.3, ease: 'power3.out' });
  // Words fade as they leave, so they never cross the bands above.
  for (const beat of beats.slice(0, -1)) gsap.fromTo(beat.firstElementChild, { opacity: 1 }, { opacity: 0, ease: 'none', immediateRender: false, scrollTrigger: { trigger: beat, start: 'bottom 80%', end: 'bottom 52%', scrub: true } });
  // Headings settle as they arrive, with the serif growing from light to heavy.
  for (const title of document.querySelectorAll('h2')) gsap.fromTo(title, { fontWeight: 200 }, { fontWeight: 620, ease: 'none', scrollTrigger: { trigger: title, start: 'top 90%', end: 'top 50%', scrub: .5 } });
}
ScrollTrigger.refresh();
tell();
ready();
