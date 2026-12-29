import './true-colors.css';
import { alertDesk } from '../kit/alert.js';
import { blazon, SIGNS } from '../kit/arms.js';
import { check, OUTCOME, POSTS, type Level } from '../kit/check.js';
import { createPlate, INKS } from '../kit/engraving.js';
import { createLamp } from '../kit/lamp.js';
import { fonts, gsap, ready, ScrollTrigger, small, smoothScroll, still } from '../kit/motion.js';
import { tester } from '../kit/tester.js';
import { DEFAULT_POINTS, RULE_LABELS, type RuleName } from '../rules/rules.js';

const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => root.querySelector<T>(selector)!;
const INK = '#1f1a4d', PAPER = '#f3f1fb';
const COLORS: Record<Level | 'none', string> = { none: 'White', low: 'Gold', medium: 'Orange', high: 'Red' };

// The stamps: each printed twice, once in lines and once in color.
const PATTERN: Record<number, string> = {
  1: '<circle cx="4" cy="4" r="1.250"/>', 2: '<path d="M-2 10L10 -2M-2 2L2 -2M6 10L10 6" stroke-width="1.150"/>', 3: '<path d="M4 0V8" stroke-width="1.500"/>',
  4: '<path d="M-2 -2L10 10M-2 6L2 10M6 -2L10 2" stroke-width="1.150"/>', 5: '<path d="M0 4H8" stroke-width="1.500"/>', 6: '<path d="M4 0V8M0 4H8" stroke-width="2.200"/>',
};
const rules = Object.keys(RULE_LABELS) as RuleName[];
const worth = (rule: RuleName) => DEFAULT_POINTS[rule as keyof typeof DEFAULT_POINTS] ?? 100;
rules.sort((a, b) => worth(b) - worth(a));
const PAIRS: [number, number][] = [[3, 0], [5, 1], [1, 6], [4, 0], [2, 6], [0, 3], [6, 1], [0, 5]];
$('.stamps').innerHTML = rules.map((rule, i) => {
  const [ground, sign] = PAIRS[(i + Math.floor(i / 8) * 3) % 8];
  const { cut, line, width } = SIGNS[rule];
  const face = (fill: (id: number) => string, edge: string) => `
    <rect x="3" y="3" width="94" height="116" fill="#fff"/><rect x="3" y="3" width="94" height="116" fill="${fill(ground)}" stroke="${edge}" stroke-width="2"/>
    <g transform="translate(20 31) scale(.6)" stroke-linejoin="round">
      ${cut ? `<path d="${cut}" fill="#fff" fill-rule="evenodd" stroke="${edge}" stroke-width="3.600"/><path d="${cut}" fill="${fill(sign)}" fill-rule="evenodd"/>` : ''}
      ${line ? `<path d="${line}" fill="none" stroke="${edge}" stroke-width="${width! + 3.6}"/><path d="${line}" fill="none" stroke="#fff" stroke-width="${width}"/><path d="${line}" fill="none" stroke="${fill(sign)}" stroke-width="${width}"/>` : ''}
    </g>`;
  const patterns = [ground, sign].filter(id => id).map(id => `<pattern id="p${i}-${id}" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="scale(.5)"><g fill="${INK}" stroke="${INK}">${PATTERN[id].replace('<circle', '<circle stroke="none"')}</g></pattern>`).join('');
  const label = RULE_LABELS[rule];
  return `<li><div class="stamp" aria-hidden="true"><svg class="a" viewBox="0 0 100 122"><defs>${patterns}</defs>${face(id => (id ? `url(#p${i}-${id})` : '#fff'), INK)}</svg><svg class="b" viewBox="0 0 100 122">${face(id => INKS[id], INKS[6])}</svg></div><p class="value lit">${worth(rule) === 100 ? 'High' : worth(rule)}</p><p class="lit">${label[0].toUpperCase()}${label.slice(1)}</p></li>`;
}).join('');

smoothScroll();
await fonts('680 100px "Texturina Variable"', '430 18px "Hanken Grotesk Variable"');

const great = $<HTMLCanvasElement>('#great');
const lamp = createLamp(small ? 150 : 290, [...document.querySelectorAll<HTMLElement>('.lit, .stamp')], () => {
  // On a phone, the lamp rests on whichever plate is nearest the middle of the screen.
  const plates = [...document.querySelectorAll<HTMLElement>('.plate, .stamps')].map(plate => plate.getBoundingClientRect());
  const middle = innerHeight / 2;
  const box = plates.reduce((best, next) => (Math.abs(next.top + next.height / 2 - middle) < Math.abs(best.top + best.height / 2 - middle) ? next : best));
  return box.top === great.getBoundingClientRect().top ? { x: box.left + box.width * (small ? .34 : .5), y: box.top + box.height * (small ? .36 : .42) } : { x: box.left + box.width / 2, y: Math.max(box.top, Math.min(box.bottom, middle)) };
});

const plates: { touch(): void }[] = [];
const plate = (canvas: HTMLCanvasElement, post: number, pitch: number) => {
  const made = createPlate(canvas, lamp, { ink: INK, paper: PAPER, pitch });
  if (made) { made.set({ ...check(POSTS[post]), text: POSTS[post].text }); plates.push(made); }
  return made;
};
plate(great, 1, small ? 6 : 9);
const LEVELS: Record<string, number> = { low: 3, medium: 2, high: 0 };
for (const canvas of document.querySelectorAll<HTMLCanvasElement>('[data-level]')) plate(canvas, LEVELS[canvas.dataset.level!], small ? 5.5 : 6.5);
const own = plate($<HTMLCanvasElement>('#own'), 0, small ? 5.5 : 7.5);
if (still) lamp.onStep(() => plates.forEach(({ touch }) => touch()));

tester($('.print'), (result, post) => {
  const bearing = { ...result, text: post.text };
  own?.set(bearing);
  $('.blazon').textContent = result.level === 'none' ? 'A blank shield, with nothing to report.' : blazon(bearing, COLORS);
  $('.verdict').textContent = result.level === 'none' ? OUTCOME.none.does : `${OUTCOME[result.level].name}, ${result.automatic ? 'set right away by one rule' : `with ${result.score} points`}. ${OUTCOME[result.level].does}`;
});
alertDesk($('.alert'));

if (!still) {
  gsap.from('h1', { fontWeight: 200, duration: 1.4, ease: 'power3.out' });
  gsap.to(great, { yPercent: -9, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });
}
ScrollTrigger.refresh();
ready();
