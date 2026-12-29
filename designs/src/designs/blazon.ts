import * as THREE from 'three';
import './blazon.css';
import { alertDesk } from '../kit/alert.js';
import { blazon, drawArms, signSvg, type Bearing, type Tinctures } from '../kit/arms.js';
import { createBanner } from '../kit/banner.js';
import { check, OUTCOME, POSTS, type Level } from '../kit/check.js';
import { ease, fonts, gsap, ready, ScrollTrigger, small, smoothScroll, still } from '../kit/motion.js';
import { counterchange, type Line } from '../kit/partition.js';
import { createStage, pointer } from '../kit/stage.js';
import { tester } from '../kit/tester.js';
import { DEFAULT_POINTS, RULE_LABELS, type RuleName } from '../rules/rules.js';

const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => root.querySelector<T>(selector)!;
const TINCTURES: Record<Level | 'none', Tinctures> = {
  none: { field: '#fbfaf7', second: '#fbfaf7', charge: '#17121a' },
  low: { field: '#f5bb25', second: '#fbfaf7', charge: '#0a5a44' },
  medium: { field: '#e8741e', second: '#17121a', charge: '#fbfaf7' },
  high: { field: '#8a1240', second: '#e8741e', charge: '#fbfaf7' },
};
const COLORS: Record<Level | 'none', string> = { none: 'White', low: 'Yellow', medium: 'Orange', high: 'Mulberry' };
const bearing = (index: number): Bearing => ({ ...check(POSTS[index]), text: POSTS[index].text });

// The roll of signs, in the checkered order that armorials used.
const rules = Object.keys(RULE_LABELS) as RuleName[];
rules.sort((a, b) => (DEFAULT_POINTS[b as keyof typeof DEFAULT_POINTS] ?? 100) - (DEFAULT_POINTS[a as keyof typeof DEFAULT_POINTS] ?? 100));
const PAIRS = [['#8a1240', '#f7a8bd'], ['#0a5a44', '#f5bb25'], ['#f7a8bd', '#8a1240'], ['#f5bb25', '#17121a'], ['#e8741e', '#17121a']];
$('.roll').innerHTML = rules.map((rule, i) => {
  const [c, d] = PAIRS[(i * 2 + Math.floor(i / 8)) % 5];
  const points = DEFAULT_POINTS[rule as keyof typeof DEFAULT_POINTS];
  const label = RULE_LABELS[rule];
  return `<li style="--c:${c};--d:${d}">${signSvg(rule)}<p><b>${points ?? 'High'}</b>${label[0].toUpperCase()}${label.slice(1)}${rule === 'harmful_word' ? ' (you set the level)' : ''}</p></li>`;
}).join('');

smoothScroll();
const fields = [...document.querySelectorAll<HTMLElement>('.field[data-line]')].map(field => counterchange(field, field.dataset.line as Line, field.dataset.way as 'pale' | 'fess'));

// The great standard, hung across the line where the two halves of the field meet.
{
  const camera = new THREE.PerspectiveCamera(30, 1, .1, 50);
  camera.position.z = 6;
  const stage = createStage($<HTMLCanvasElement>('#standard'), camera);
  if (stage) {
    const banner = createBanner(stage, TINCTURES);
    banner.set(bearing(0), false);
    stage.scene.add(banner.root);
    const drop = { value: still ? 1 : 0 };
    stage.onResize((width, height) => {
      const half = Math.tan(THREE.MathUtils.degToRad(15)) * 6;
      const size = small ? .8 : Math.min(1, (width / height) * .6);
      banner.root.scale.setScalar(size);
      banner.root.position.set(small ? 0 : half * (width / height) * .64, small ? half * .13 : half * .8, 0);
    });
    stage.onFrame(({ dt, time }) => {
      banner.uniforms.uDrop.value = drop.value;
      banner.update(dt, time, pointer.x * .9);
    });
    if (!still) {
      gsap.to(drop, { value: 1, duration: 1.5, ease: 'bounce.out', delay: .25 });
      // The banner changes to each sample post in turn, slowly enough to look at.
      let next = 0;
      setInterval(() => { if (scrollY < innerHeight) banner.set(bearing(next = (next + 1) % 4)); }, 5200);
    }
  }
}

const [hero, court] = fields;
if (still) { hero.cut(.5); court.cut(.56); } else {
  const line = { at: 1.1, lean: 0 };
  gsap.to(line, { at: .5, duration: 1.5, ease: 'power3.inOut', delay: .1 });
  gsap.ticker.add(() => { if (scrollY < innerHeight * 1.2) { line.lean = ease(line.lean, pointer.x * .05, 3, .016); hero.cut(line.at + line.lean); } });
  const step = { at: 1 };
  gsap.to(step, { at: .5, ease: 'none', onUpdate: () => court.cut(step.at), scrollTrigger: { trigger: '.court', start: 'top 60%', end: 'bottom bottom', scrub: .6 } });
  court.cut(1);
  gsap.from('.levels h3', { yPercent: 60, duration: 1, ease: 'back.out(1.4)', stagger: .12, scrollTrigger: { trigger: '.levels', start: 'top 45%' } });
}

// The visitor's own arms.
{
  const camera = new THREE.PerspectiveCamera(30, 1, .1, 50);
  camera.position.z = 6;
  const stage = createStage($<HTMLCanvasElement>('#arms'), camera);
  const banner = stage && createBanner(stage, TINCTURES);
  if (stage && banner) {
    stage.scene.add(banner.root);
    stage.onResize((width, height) => {
      const size = Math.min(1.2, (width / height) * 1.5);
      banner.root.scale.setScalar(size);
      banner.root.position.set(small ? 0 : -.1, size * 1.02, 0);
    });
    stage.onFrame(({ dt, time }) => banner.update(dt, time, pointer.x * .6));
  }
  const GROUNDS: Record<Level | 'none', string> = { none: '#0a5a44', low: '#0a5a44', medium: '#f7a8bd', high: '#f7a8bd' };
  tester($('.draw'), (result, post) => {
    const arms = { ...result, text: post.text };
    banner?.set(arms);
    stage?.touch();
    $('.easel').style.background = GROUNDS[result.level];
    $('.blazon').textContent = blazon(arms, COLORS);
    $('.verdict').textContent = result.level === 'none' ? OUTCOME.none.does : `${OUTCOME[result.level].name}, ${result.automatic ? 'set right away by one rule' : `with ${result.score} points`}. ${OUTCOME[result.level].does}`;
  });
}

// The alert's crest is the same arms, drawn flat.
{
  const crest = document.createElement('canvas');
  crest.width = 340; crest.height = 560;
  drawArms(crest.getContext('2d')!, 340, 560, bearing(0), TINCTURES.high);
  $('.crest').append(crest);
  alertDesk($('.alert'));
}

// A line of banners to finish.
{
  const camera = new THREE.PerspectiveCamera(24, 1, .1, 50);
  camera.position.z = 9;
  const stage = createStage($<HTMLCanvasElement>('#line'), camera);
  if (stage) {
    const banners = [3, 1, 0, 2, 4].slice(0, small ? 3 : 5).map(index => { const banner = createBanner(stage, TINCTURES); banner.set(bearing(index), false); stage.scene.add(banner.root); return banner; });
    stage.onResize((width, height) => {
      const halfY = Math.tan(THREE.MathUtils.degToRad(12)) * 9;
      const halfX = halfY * (width / height);
      const step = (halfX * 2) / banners.length;
      const size = Math.min(step / 2.02, 1.5);
      banners.forEach(({ root }, i) => { root.scale.setScalar(size); root.position.set((i - (banners.length - 1) / 2) * step, halfY * .78, 0); });
    });
    stage.onFrame(({ dt, time }) => banners.forEach(banner => banner.update(dt, time, .35 + pointer.x * .5)));
  }
}

await fonts('640 100px "Grenze Gotisch Variable"', '400 20px "Grenze"');
fields.forEach(field => field.measure());
ScrollTrigger.refresh();
ready();
