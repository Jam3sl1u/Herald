import './marble-run.css';
import { alertDesk } from '../kit/alert.js';
import { check, OUTCOME, POSTS, type Level } from '../kit/check.js';
import { createRun, type Size } from '../kit/marbles.js';
import { fonts, gsap, ready, ScrollTrigger, smoothScroll, still } from '../kit/motion.js';
import { tester } from '../kit/tester.js';

const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => root.querySelector<T>(selector)!;
const SIZE: Record<Level | 'none', Size> = { none: 0, low: 1, medium: 2, high: 3 };
const WHERE = ['It falls straight through.', 'It drops through the second gap.', 'It drops through the third gap.', 'It rolls off the end.'];

$('.sizes').innerHTML = [4, 3, 2, 0].map(i => {
  const { level, score } = check(POSTS[i]);
  return `<li><i class="ball" data-ball="${SIZE[level]}"></i><b>${score}</b><p>${POSTS[i].text}</p></li>`;
}).join('');

smoothScroll();
await fonts('100px "Special Gothic Expanded One"', '430 19px "Special Gothic Variable"');

let run: ReturnType<typeof createRun> = null;
let size: Size = 3;
const button = $('#release');
const drop = () => {
  const box = button.getBoundingClientRect();
  run?.drop(size, box.left + box.width * .5, box.bottom + scrollY);
  if (!still) gsap.fromTo(button, { y: 9 }, { y: 0, duration: .5, ease: 'elastic.out(1.1, .4)' });
};
button.addEventListener('click', drop);
let first = true;
tester($('.try'), (result, _post, typed) => {
  size = SIZE[result.level];
  const points = result.automatic ? 'One rule sets the level right away.' : `${result.score} points.`;
  $('.result').innerHTML = `<b>${result.level === 'none' ? 'Harmless' : OUTCOME[result.level].name}.</b> ${points} ${WHERE[size]}`;
  // A sample drops as soon as you pick it. Your own words wait for the button.
  if (!typed && !first) drop();
  first = false;
});

const tray = $('.tray');
alertDesk($('.alert'), (state, before) => {
  if (state === 'deleted') { tray.classList.add('open'); run?.open(); }
  else if (before === 'deleted') { tray.classList.remove('open'); run?.refill(); }
});

// The marbles come last, once every element they roll on is in its place.
run = createRun($<HTMLCanvasElement>('#marbles'), $('main'), {
  colors: [['#8cc3e8', '#ffffff'], ['#ffc60a', '#fff3c4'], ['#ff7a1c', '#ffe0c2'], ['#e2321c', '#1b0503']],
  onHigh: () => { if (!still) gsap.fromTo('.bin:nth-child(4)', { borderColor: '#e2321c' }, { borderColor: '#000', duration: .9 }); },
});
ScrollTrigger.refresh();
ready();
