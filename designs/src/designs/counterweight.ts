import * as THREE from 'three';
import './counterweight.css';
import { alertDesk } from '../kit/alert.js';
import { check, OUTCOME, POSTS, weigh, type Post } from '../kit/check.js';
import { GROUP, outline, toPath } from '../kit/leaves.js';
import { createMobile } from '../kit/mobile.js';
import { ease, fonts, gsap, ready, ScrollTrigger, small, smoothScroll, still } from '../kit/motion.js';
import { createStage, pointer } from '../kit/stage.js';
import { tester } from '../kit/tester.js';
import { DEFAULT_POINTS, RULE_LABELS, type PointRule } from '../rules/rules.js';

const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => root.querySelector<T>(selector)!;
const PAINT = { core: '#e2321c', everyday: '#f7bf0a', supporting: '#fbfcfb', automatic: '#15171a' };
const rules = (Object.keys(DEFAULT_POINTS) as PointRule[]).sort((a, b) => DEFAULT_POINTS[b] - DEFAULT_POINTS[a]);
$('.sheet').innerHTML = rules.map(rule => {
  const dots = outline(rule);
  const box = new THREE.Box2().setFromPoints(dots);
  const size = box.getSize(new THREE.Vector2()).multiplyScalar(92);
  const label = RULE_LABELS[rule];
  return `<li><svg width="${size.x.toFixed(0)}" height="${size.y.toFixed(0)}" viewBox="${(box.min.x * 92).toFixed(1)} ${(-box.max.y * 92).toFixed(1)} ${size.x.toFixed(1)} ${size.y.toFixed(1)}" aria-hidden="true"><path d="${toPath(dots, 92)}" fill="${PAINT[GROUP[rule]]}"/></svg><b>${DEFAULT_POINTS[rule]}</b><span>${label[0].toUpperCase()}${label.slice(1)}</span></li>`;
}).join('');

smoothScroll();

// The room: one mobile that hangs in front of the wall for the whole page.
const camera = new THREE.PerspectiveCamera(32, 1, .1, 60);
camera.position.set(0, 0, 13);
const stage = createStage($<HTMLCanvasElement>('#room'), camera, { shadows: true });
const mobile = createMobile(PAINT);
const place = { x: small ? .06 : .36, y: small ? .8 : .74, size: small ? .84 : .86 };
let breeze = 0;

if (stage) {
  stage.renderer.shadowMap.type = THREE.VSMShadowMap;
  stage.renderer.toneMapping = THREE.NoToneMapping;
  const sun = new THREE.DirectionalLight('#fff6e6', 2.5);
  sun.position.set(-5, 7, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
  sun.shadow.radius = 7;
  sun.shadow.blurSamples = 14;
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 30 });
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), new THREE.ShadowMaterial({ color: '#1d4358', opacity: .3 }));
  wall.position.z = -2.3;
  wall.receiveShadow = true;
  stage.scene.add(new THREE.HemisphereLight('#eef7ff', '#8fb4c6', 1.7), sun, wall, mobile.root);

  let half = { x: 1, y: 1 };
  stage.onResize((width, height) => {
    half.y = Math.tan(THREE.MathUtils.degToRad(16)) * 13;
    half.x = half.y * (width / height);
  });
  stage.onFrame(({ dt, time }) => {
    breeze = ease(breeze, pointer.x, 1.2, dt);
    mobile.root.position.set(place.x * half.x, place.y * half.y, 0);
    mobile.root.scale.setScalar(place.size * Math.min(1, half.x / 3.4));
    mobile.update(dt, time, breeze);
  });
}
const hang = (post: Post) => { const result = check(post); mobile.load(result.reasons, result.score, result.automatic); stage?.touch(); };
// Sets off seven rules at once, which makes a good mobile.
const BUSY: Post = { text: 'f r e e MacBook and gift cards for the first 10 people, text me https://bit.ly/x', days: 400, channels: 4 };
hang(BUSY);

if (!still) {
  // The mobile is lifted out of the way where the page needs the wall, and lowered again where it matters.
  const move = (trigger: string, start: string, end: string, to: gsap.TweenVars) => gsap.to(place, { ...to, ease: 'sine.inOut', immediateRender: false, scrollTrigger: { trigger, start, end, scrub: .9 } });
  const side = small ? .02 : .36;
  move('.steel', 'top bottom', 'top 30%', { y: 3.4 });
  move('.scale', 'top 90%', 'top top', { x: side, y: small ? .8 : .66, size: small ? .84 : .92 });
  move('.hand', 'top 85%', 'top top', { x: small ? .02 : .42, y: small ? .86 : .62, size: small ? .84 : 1 });
  // Weight arrives in the headline one word at a time.
  gsap.from('h1 span', { fontWeight: 1, duration: 1.5, ease: 'elastic.out(1, .55)', stagger: .13, delay: .15 });
  gsap.from('.sheet li', { y: -60, rotation: () => gsap.utils.random(-16, 16), duration: 1.4, ease: 'elastic.out(1, .5)', stagger: .04, scrollTrigger: { trigger: '.sheet', start: 'top 85%' } });
}

let testing = false;
let last: Post = POSTS[0];
tester($('.scale'), (result, post) => {
  const spoken = $('.spoken');
  const words = weigh(post.text.slice(0, 160), result.reasons);
  spoken.classList.toggle('long', post.text.length > 46);
  // Reusing the same elements lets each word's weight move instead of jump.
  while (spoken.children.length > words.length) spoken.lastElementChild!.remove();
  while (spoken.children.length < words.length) spoken.append(document.createElement('span'));
  words.forEach(({ word, points }, i) => {
    const part = spoken.children[i] as HTMLElement;
    part.textContent = word;
    part.style.fontWeight = String(points ? Math.min(1000, 480 + points * 12) : 90);
  });
  $('.points').textContent = String(result.score);
  $('.points').style.fontWeight = String(Math.max(40, Math.min(1000, (result.automatic ? 100 : result.score) * 10)));
  $('.reading h3').textContent = OUTCOME[result.level].name;
  $('.does').textContent = result.automatic ? `A black weight sets this one right away. ${OUTCOME[result.level].does}` : OUTCOME[result.level].does;
  last = post;
  if (testing) { mobile.load(result.reasons, result.score, result.automatic); stage?.touch(); }
});
testing = true;

alertDesk($('.alert'), (state, before) => {
  if (state === 'deleted') mobile.drop();
  else if (before === 'deleted') hang(POSTS[0]);
  stage?.touch();
});
// The mobile shows the post that each part of the page is about.
ScrollTrigger.create({ trigger: '.scale', start: 'top 80%', onEnter: () => hang(last), onEnterBack: () => hang(last) });
ScrollTrigger.create({ trigger: '.hand', start: 'top 70%', onEnter: () => { if ($('.alert').dataset.state !== 'deleted') hang(POSTS[0]); } });
ScrollTrigger.create({ trigger: '.steel', start: 'top top', onEnterBack: () => hang(BUSY) });

await fonts('1000 100px "Sofia Sans Variable"');
ScrollTrigger.refresh();
ready();
