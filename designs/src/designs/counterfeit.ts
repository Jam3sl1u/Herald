import * as THREE from 'three';
import './counterfeit.css';
import { alertDesk } from '../kit/alert.js';
import { OUTCOME, weigh } from '../kit/check.js';
import { LAMP, lampUniforms, ringMesh, ringPath, type Ring } from '../kit/guilloche.js';
import { ease, fonts, gsap, ready, ScrollTrigger, small, smoothScroll, still, touch } from '../kit/motion.js';
import { createStage, pointer } from '../kit/stage.js';
import { tester } from '../kit/tester.js';

const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => root.querySelector<T>(selector)!;
const INKS: [string, string, string] = ['#0b5966', '#cf4a80', '#d39a26'];
const GLOW: [string, string] = ['#d8ff5a', '#ff7f45'];
const REACH = small ? 128 : 235;

smoothScroll();

// The press: lines drawn over the whole window, behind the page.
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -10, 10);
const stage = createStage($<HTMLCanvasElement>('#press'), camera, { alpha: false });
const lamp = lampUniforms();
lamp.uReach.value = REACH;
const at = { x: -400, y: innerHeight * .5 };
const goal = { x: -400, y: innerHeight * .5 };

if (stage) {
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    depthTest: false, uniforms: { ...lamp },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      ${LAMP}
      void main() {
        float d = distance(vec2(gl_FragCoord.x, uHeight - gl_FragCoord.y), uLamp * uPixel) / (uReach * uPixel);
        vec3 page = vec3(.894, .922, .902);
        vec3 lit = mix(vec3(.26, .13, .84), vec3(.11, .04, .42), smoothstep(0.0, .95, d));
        // A faint violet spill beyond the edge, as a real lamp has.
        page = mix(page, vec3(.72, .70, .93), .55 * (1.0 - smoothstep(.9, 1.55, d)));
        gl_FragColor = vec4(mix(page, lit, lamp()), 1.0);
      }`,
  }));
  paper.frustumCulled = false;
  paper.renderOrder = -2;
  stage.scene.add(paper);

  // Fibers mixed into the paper. They show only under the lamp, as on real notes.
  const fibers = new Float32Array(900 * 6);
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * 4 - 2, y = Math.random() * 2.4 - 1.2, turn = Math.random() * 6.28, long = .012 + Math.random() * .016;
    fibers.set([x, y, 0, x + Math.cos(turn) * long, y + Math.sin(turn) * long, 0], i * 6);
  }
  const fiberShape = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(fibers, 3));
  const fiberInk = new THREE.ShaderMaterial({
    transparent: true, depthTest: false, uniforms: { ...lamp },
    vertexShader: 'varying float vHue; void main() { vHue = fract(position.x * 7.0 + position.y * 3.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `${LAMP} varying float vHue; void main() { gl_FragColor = vec4(vHue < .4 ? vec3(.4, .95, 1.0) : vHue < .7 ? vec3(1.0, .5, .3) : vec3(.85, 1.0, .4), lamp() * .85); }`,
  });
  stage.scene.add(new THREE.LineSegments(fiberShape, fiberInk));

  const rose = new THREE.Group();
  const RINGS: Ring[] = [
    { lines: 26, radius: .2, depth: .13, waves: 9, swell: .45, swells: 3 },
    { lines: 34, radius: .47, depth: .12, waves: 24, swell: .5, swells: 8 },
    { lines: 30, radius: .72, depth: .1, waves: 48, swell: .6, swells: 12 },
    { lines: 22, radius: .93, depth: .055, waves: 90, swell: .5, swells: 30 },
  ];
  const rings = RINGS.map(ring => ringMesh(ring, lamp, INKS, GLOW, small ? .3 : .62, small ? 700 : 1100));
  rose.add(...rings);
  // A wide, faint underprint across the whole sheet.
  const under = ringMesh({ lines: 40, radius: 1.9, depth: .62, waves: 14, swell: .4, swells: 5, twist: .7 }, lamp, INKS, GLOW, .2, 900);
  stage.scene.add(under, rose);

  const place = { x: .46, y: .02, size: 1.02, spin: 0, grow: still ? 1 : 0 };
  stage.onResize((width, height) => {
    const ratio = width / height;
    camera.left = -ratio; camera.right = ratio;
    camera.updateProjectionMatrix();
    const pixel = stage.renderer.getPixelRatio();
    lamp.uPixel.value = pixel;
    lamp.uHeight.value = height * pixel;
    lamp.uWidth.value = width * pixel;
  });
  stage.onFrame(({ dt, time }) => {
    lamp.uLamp.value.set(at.x, at.y);
    const ratio = stage.width / stage.height;
    rose.position.set(place.x * ratio, place.y, 0);
    rose.scale.setScalar(place.size * Math.min(1, ratio * .95));
    rose.rotation.z = place.spin + time * .012;
    rings.forEach((ring, i) => {
      ring.material.uniforms.uTime.value = time * (i % 2 ? -.16 : .13) + place.spin * (i % 2 ? 5 : -4);
      ring.material.uniforms.uGrow.value = ease(ring.material.uniforms.uGrow.value, place.grow, 3.2 - i * .5, dt);
    });
    under.material.uniforms.uTime.value = time * .06 + place.spin;
  });
  for (const ring of rings) ring.material.uniforms.uGrow.value = still ? 1 : .001;
  place.grow = 1;

  if (!still) {
    // The rosette moves around the sheet as you read, and ends up as the picture behind the last section.
    const path = gsap.timeline({ scrollTrigger: { trigger: 'main', start: 'top top', end: 'bottom bottom', scrub: 1.2 }, defaults: { ease: 'sine.inOut' } });
    path.to(place, { x: .78, y: .3, size: 1.2, spin: 1.1, duration: 1 })
      .to(place, { x: 0, y: -.1, size: 1.7, spin: 1.7, duration: .7 })
      .to(place, { x: 1.02, y: -.35, size: 1.15, spin: 2.3, duration: .8 })
      .to(place, { x: .95, y: .15, size: 1.25, spin: 3, duration: 1 })
      .to(place, { x: .52, y: .05, size: 1.05, spin: 3.8, duration: 1 });
  }
}

// The lamp. It follows the pointer, or the keyboard, and on a phone it rests on whatever matters most.
const lit = [...document.querySelectorAll<HTMLElement>('.lit, .swap')];
const link = $('.post');
const rest = () => {
  const box = link.getBoundingClientRect();
  return { x: box.left + box.width * (small ? .42 : .43), y: box.top + box.height * (small ? .7 : 1.02) };
};
let held = touch || still;
let sweeping = !still;
if (!touch) addEventListener('pointermove', () => { if (!sweeping) { goal.x = pointer.px; goal.y = pointer.py; held = false; } }, { passive: true });
addEventListener('pointerdown', event => { if (touch) { goal.x = event.clientX; goal.y = event.clientY; held = false; } }, { passive: true });
addEventListener('scroll', () => { if (touch) held = true; }, { passive: true });
addEventListener('focusin', event => {
  if (!(event.target as HTMLElement).matches(':focus-visible')) return;
  const box = (event.target as HTMLElement).getBoundingClientRect();
  goal.x = box.left + box.width / 2; goal.y = box.top + box.height / 2; held = false;
});

let before = performance.now();
function follow(now: number) {
  const dt = Math.min((now - before) / 1000, .05);
  before = now;
  if (held) Object.assign(goal, rest());
  at.x = still ? goal.x : ease(at.x, goal.x, sweeping ? 2.4 : 11, dt);
  at.y = still ? goal.y : ease(at.y, goal.y, sweeping ? 2.4 : 11, dt);
  // Read every position first, then write, so the browser measures the page only once.
  const boxes = lit.map(element => element.getBoundingClientRect());
  lit.forEach((element, i) => {
    const box = boxes[i];
    if (box.bottom < -REACH || box.top > innerHeight + REACH) return;
    element.style.setProperty('--lx', `${(at.x - box.left).toFixed(1)}px`);
    element.style.setProperty('--ly', `${(at.y - box.top).toFixed(1)}px`);
  });
  if (still) stage?.touch(); else requestAnimationFrame(follow);
}
if (still) for (const event of ['scroll', 'resize', 'pointermove']) addEventListener(event, () => { if (event === 'pointermove' && !touch) { goal.x = pointer.px; goal.y = pointer.py; held = false; } requestAnimationFrame(follow); }, { passive: true });

// The three notes. Each has its own pattern.
const PATTERNS: Ring[][] = [
  [{ lines: 14, radius: .55, depth: .34, waves: 6, swell: .3, swells: 3 }, { lines: 14, radius: .98, depth: .1, waves: 36, swell: .4, swells: 9 }],
  [{ lines: 16, radius: .5, depth: .36, waves: 10, swell: .5, swells: 5 }, { lines: 16, radius: 1, depth: .12, waves: 40, swell: .6, swells: 10 }],
  [{ lines: 20, radius: .52, depth: .42, waves: 15, swell: .7, swells: 5 }, { lines: 18, radius: 1.06, depth: .14, waves: 60, swell: .7, swells: 12 }],
];
const engrave = (svg: SVGElement, rings: Ring[], size: number, cx: number, cy: number) => {
  svg.setAttribute('viewBox', '0 0 760 372');
  svg.setAttribute('preserveAspectRatio', 'xMaxYMid slice');
  svg.innerHTML = rings.map((ring, i) => `<path d="${ringPath(ring, size, cx, cy, 220 + ring.waves * 6)}" fill="none" stroke="var(--${i ? 'two' : 'one'})" stroke-width=".7" opacity=".62"/>`).join('');
};
const notes = [...document.querySelectorAll<HTMLElement>('.note')];
notes.forEach((note, i) => engrave($('svg', note), PATTERNS[i], 170, 560, 186));

if (!still && innerHeight > 560) {
  const spread = small ? 0 : 1;
  gsap.set(notes, { transformOrigin: '50% 140%' });
  gsap.timeline({ scrollTrigger: { trigger: '.fan', start: 'top top', end: '+=130%', pin: true, scrub: .8 } })
    .fromTo(notes[0], { rotation: 0, y: 0 }, { rotation: -13 * spread, xPercent: -26 * spread, y: small ? -90 : 26, ease: 'none' }, 0)
    .fromTo(notes[1], { rotation: 1.5, y: () => innerHeight * .9 }, { rotation: 0, y: small ? 60 : 0, ease: 'power2.out' }, .05)
    .fromTo(notes[2], { rotation: 6, y: () => innerHeight * 1.1 }, { rotation: 13 * spread, xPercent: 26 * spread, y: small ? 210 : 26, ease: 'power2.out' }, .4);
}

// The proof: a note printed from whatever the visitor writes.
const proof = $('.proof');
tester($('.checks'), (result, post) => {
  proof.dataset.level = result.level;
  const printed = $('.printed', proof);
  printed.replaceChildren(...weigh(post.text, result.reasons).flatMap(({ word, points }) => {
    const part = document.createElement(points ? 'b' : 'span');
    part.textContent = word;
    return [part, ' '];
  }));
  if (!post.text.trim()) printed.textContent = 'Write something to check it.';
  $('.found', proof).innerHTML = result.reasons.map(reason => `<li><span>${reason.label[0].toUpperCase()}${reason.label.slice(1)}</span><span>${reason.points ? `+${reason.points}` : 'High at once'}</span></li>`).join('');
  $('.value', proof).textContent = String(result.score);
  $('.total h3', proof).textContent = OUTCOME[result.level].name;
  $('.total div p', proof).textContent = OUTCOME[result.level].does;
  // The pattern grows with the score, so no two posts print the same note.
  const seed = [...post.text].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)!) % 997, 7);
  const depth = Math.min(1, result.score / 100);
  engrave($('.weave', proof), [
    { lines: 6 + Math.round(depth * 12), radius: .5, depth: .12 + depth * .34, waves: 5 + (seed % 9), swell: .2 + (seed % 5) / 10, swells: 2 + (seed % 5) },
    { lines: 6 + Math.round(depth * 12), radius: 1.02, depth: .05 + depth * .11, waves: 24 + (seed % 30), swell: .5, swells: 6 + (seed % 7) },
  ], 190, 590, 250);
});

// The alert. Deleting it runs the note through a shredder.
const alert = $('.alert');
alertDesk(alert, state => {
  const bin = $('.shred');
  if (state !== 'deleted' || still) { bin.replaceChildren(); return; }
  const slip = $('.slip');
  const box = slip.getBoundingClientRect();
  const count = small ? 22 : 40;
  bin.replaceChildren(...Array.from({ length: count }, (_, i) => {
    const strip = document.createElement('i');
    const wide = box.width / count;
    strip.style.cssText = `left:${slip.offsetLeft + i * wide}px;width:${wide + .5}px;height:${box.height + slip.offsetTop}px;background-image:repeating-linear-gradient(${80 + (i % 7) * 4}deg,#c93b7455 0 1px,#0000 1px ${5 + (i % 3)}px)`;
    return strip;
  }));
  gsap.to(bin.children, { y: () => 380 + Math.random() * 320, x: () => gsap.utils.random(-50, 50), rotation: () => gsap.utils.random(-70, 70), autoAlpha: 0, duration: 1.7, ease: 'power2.in', stagger: { each: .012, from: 'random' } });
});

await fonts('760 100px "Anybody Variable"', '400 17px "Hanken Grotesk Variable"');
ScrollTrigger.refresh();
requestAnimationFrame(follow);
// One entrance: the lamp crosses the page and stops on the link.
if (sweeping) {
  at.x = -REACH; at.y = innerHeight * .35;
  held = true;
  setTimeout(() => { sweeping = false; }, 2200);
}
ready();
