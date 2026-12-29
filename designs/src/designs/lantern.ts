import './lantern.css';
import { alertDesk } from '../kit/alert.js';
import { check, OUTCOME, POSTS } from '../kit/check.js';
import { createLamp } from '../kit/lamp.js';
import { fonts, gsap, ready, small, smoothScroll, SplitText, still } from '../kit/motion.js';
import { tester } from '../kit/tester.js';
import { createWall } from '../kit/wall.js';
import { DEFAULT_POINTS, RULE_LABELS } from '../rules/rules.js';

const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => root.querySelector<T>(selector)!;
const FONT = '"Geologica Variable", sans-serif';
const SHINE = { none: 0, low: .22, medium: .6, high: 1 };
const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

// What people wrote. Herald's own rules decide which of these are gold.
const WROTE: [string, string][] = [
  ['maya', 'anyone driving back at 6?'], ['noah', 'found the stapler'], ['lina', 'game night moved to Friday'], ['nitro gifts', 'free nitro https://dlscord-gift.com/x'], ['owen', 'van keys are in the office'],
  ['priya', 'thank you all for last night'], ['jun', 'we need two more tables'], ['theo', 'I have a truck'], ['cam', 'set up starts at 5'], ['sam', 'Giving away my MacBook for free, dm me'],
  ['ada', 'who took the good speaker'], ['ben', 'choir is in room 204 today'], ['maya', 'two seats left'], ['kit', 'Earn $500/week from home, WhatsApp me'], ['noah', 'does anyone have a stapler'],
  ['ruth', 'the pasta was so good'], ['lina', 'bring a jacket, it gets cold'], ['owen', 'practice is at 7 now'], ['dee', 'Selling 2 concert tickets $80 each, text me'], ['jun', 'happy birthday Theo!'],
  ['ada', 'photos are up'], ['cam', 'bringing snacks'], ['steam help', 'account flagged, verify at https://steamcommunlty.com/login'], ['ben', 'can someone lock up tonight?'], ['priya', 'I can, no worries'],
  ['theo', 'leaving from the north lot'], ['ruth', 'sign up sheet is on the table'], ['vip', 'Free PS5 giveaway, dm me now, only 3 left'], ['kit', 'see you Sunday'], ['maya', 'you are the best'],
];
const reasons = new Map<string, string>();
const posts = WROTE.map(([name, text]) => {
  const result = check({ text, days: 400, channels: name === 'sam' ? 4 : 1 });
  if (result.level !== 'none') reasons.set(text, `<b>${OUTCOME[result.level].name}${result.automatic ? '' : `, ${result.score} points`}</b>${capital(result.reasons.map(({ label }) => label).join(', '))}`);
  return { name, text, gold: SHINE[result.level] };
});

$('.signs').innerHTML = (['repeat_many', 'pricey_giveaway', 'money_bait', 'unknown_link', 'off_platform', 'asks_dm'] as const).map(rule => `<div><dt>${capital(RULE_LABELS[rule])}</dt><dd>${DEFAULT_POINTS[rule]}</dd></div>`).join('')
  + `<div><dt>${capital(RULE_LABELS.fake_site)}</dt><dd>High right away</dd></div>`;

smoothScroll();
await fonts(`700 34px ${FONT}`, `500 42px ${FONT}`, `600 100px ${FONT}`);

let wall: ReturnType<typeof createWall> = null;
let sway = 0;
const lamp = createLamp(420, [], () => {
  // Left alone, the lantern hangs by the nearest thing that glitters.
  const near = wall?.nearest(innerWidth * (small ? .5 : .72), innerHeight * (small ? .3 : .42)) ?? { x: innerWidth / 2, y: innerHeight / 2 };
  sway += .012;
  return { x: near.x + Math.sin(sway) * 26, y: near.y + 18 + Math.cos(sway * .7) * 10 };
});

const own = $('#own');
const show = (slot: HTMLElement, text: string, gold: number) => { $('p', slot).textContent = text; wall?.hang(slot, { name: '', text, gold }); };
let last: Parameters<typeof show> = [own, '', 0];
tester($('.try'), (result, post) => {
  last = [own, post.text, SHINE[result.level]];
  show(...last);
  const why = result.reasons.map(({ label }) => label).join(', ');
  $('.result').innerHTML = result.level === 'none' ? `<b>Just clay.</b> ${OUTCOME.none.does}` : `<b>${OUTCOME[result.level].name}${result.automatic ? '' : `, ${result.score} points`}.</b> ${capital(why)}. ${OUTCOME[result.level].does}`;
});
const taken = $('#taken');
alertDesk($('.alert'), (state, before) => { if (state === 'deleted') wall?.fall(taken, true); else if (before === 'deleted') wall?.fall(taken, false); });

// The wall goes up last, once every niche has its final size.
wall = createWall($<HTMLCanvasElement>('#wall'), $('main'), posts, FONT, lamp);
show(...last);
show(taken, POSTS[0].text, 1);
for (const slot of document.querySelectorAll<HTMLElement>('.levels .slot')) { const post = POSTS[Number(slot.dataset.post)]; show(slot, post.text, SHINE[check(post).level]); }

const letters = [...document.querySelectorAll<HTMLElement>('.cut')].flatMap(title => new SplitText(title, { type: 'words,chars', aria: 'auto' }).chars as HTMLElement[]);
const tag = $('#tag');
lamp.onStep(() => {
  const boxes = letters.map(letter => letter.getBoundingClientRect());
  letters.forEach((letter, i) => {
    const box = boxes[i];
    if (box.bottom < 0 || box.top > innerHeight) return;
    const near = 1 - Math.min(1, Math.hypot(box.left + box.width / 2 - lamp.x, box.top + box.height / 2 - lamp.y) / 460);
    // In steps of ten, so that most frames change nothing.
    const cut = String(Math.round(Math.min(1, near * 1.7) * 10) * 10);
    if (letter.dataset.cut !== cut) { letter.dataset.cut = cut; letter.style.setProperty('--cut', cut); }
  });
  const found = wall?.under(lamp.x, lamp.y);
  tag.classList.toggle('on', !!found);
  if (found) {
    const says = reasons.get(found.said.text)!;
    if (tag.dataset.for !== found.said.text) { tag.dataset.for = found.said.text; tag.innerHTML = says; }
    tag.style.translate = `${Math.max(12, Math.min(innerWidth - tag.offsetWidth - 12, found.left + 10))}px ${found.above ? found.y - tag.offsetHeight - 8 : found.y + 8}px`;
  }
  if (still) wall?.touch();
});

if (!still) gsap.from('h1 div div', { opacity: 0, duration: 1.2, stagger: { each: .035, from: 'random' }, ease: 'power2.out' });
ready();
