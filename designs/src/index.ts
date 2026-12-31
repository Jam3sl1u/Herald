import './index.css';

type Design = { id: string; name: string; font: string; idea: string; made: string; from?: string };
const DESIGNS: Design[] = [
  { id: 'counterfeit', name: 'Counterfeit', font: "720 2.1rem 'Anybody Variable'", idea: 'A scam is a forged message, so the page is printed like a banknote. An ultraviolet lamp follows you and shows what each fake hides.', made: 'three.js line shaders, GSAP, Lenis' },
  { id: 'counterweight', name: 'Counterweight', font: "860 2.1rem 'Sofia Sans Variable'", idea: 'Every post has a weight. Rules hang as steel shapes on a mobile that tips when a post is a scam, and the type gets heavier with the points.', made: 'three.js, a balance simulation, GSAP, Lenis' },
  { id: 'blazon', name: 'Blazon', font: "640 2.5rem 'Grenze Gotisch Variable'", idea: 'Real heralds knew people by their arms. Each rule has its own sign, and every post you write gets a shield on a moving cloth banner.', made: 'three.js cloth, GSAP, Lenis' },
  { id: 'pneumatic', name: 'Pneumatic', font: "800 2.1rem 'Gabarito Variable'", idea: 'Posts travel through a building of orange pipes to a gauge, a sorter, and a tray where a person decides.', made: 'three.js, N8AO ambient shadows, GSAP, Lenis' },
  { id: 'night-watch', name: 'Night watch', font: "640 2.1rem 'Piazzolla Variable'", idea: 'One scam, followed from 1:47 am until Herald forgets it 30 days later. Channels are ribbons, and the sky keeps time as you scroll.', made: 'three.js ribbons and sky, GSAP, Lenis' },
  { id: 'tidings', name: 'Tidings', font: "600 2.1rem 'Reem Kufi Variable'", idea: 'The best-known herald is an angel. This one is folded from paper and flies with you over Bethlehem at night. The worse the news, the more trumpets.', made: 'three.js paper folding, GSAP, Lenis' },
  { id: 'true-colors', name: 'True colors', font: "680 2.1rem 'Texturina Variable'", from: 'Counterfeit and Blazon', idea: 'Shields engraved in one ink, where every line pattern stands for a color. Move the lamp over them to see it.', made: 'three.js engraving shader, GSAP, Lenis' },
  { id: 'marble-run', name: 'Marble run', font: "400 1.8rem 'Special Gothic Expanded One'", from: 'Pneumatic and Counterweight', idea: 'The page is the machine. Marbles sized by risk roll along the headings, and a sorter drops each one where it belongs.', made: 'Matter.js physics, three.js, GSAP, Lenis' },
  { id: 'lantern', name: 'Lantern', font: "680 2.1rem 'Geologica Variable'", from: 'Night watch and Counterfeit', idea: "A dark wall of carved posts. Carry a lantern along it, and the scams turn out to be fool's gold.", made: 'three.js, postprocessing bloom, GSAP, Lenis' },
  { id: 'vigil', name: 'Vigil', font: "600 2.1rem 'Reem Kufi Variable'", from: 'Night watch and Tidings', idea: 'One night over a paper town. The angel holds a scroll for each channel, four copies of a scam go into its trumpet, and one call comes out. The moon keeps time.', made: 'three.js paper scrolls, GSAP, Lenis' },
];

const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
for (const group of ['direction', 'mix']) {
  $(`[data-group="${group}"]`).innerHTML = DESIGNS.filter(({ from }) => (group === 'mix') === !!from).map(({ id, name, font, idea, made, from }) => `
    <li><a href="#${id}"><span class="frames" style="background-image:url(previews/${id}.webp)"></span><h3 style="font:${font.replace('rem ', 'rem/1.05 ')}">${name}</h3></a>
    <p>${idea}</p><p class="made">${from ? `Combines ${from}. ` : ''}Made with ${made}.</p></li>`).join('');
}
// Sliding across a picture flips through five places on that page.
for (const frames of document.querySelectorAll<HTMLElement>('.frames')) {
  frames.addEventListener('pointermove', event => frames.style.setProperty('--frame', String(Math.min(4, Math.floor((event.offsetX / frames.offsetWidth) * 5)))));
  frames.addEventListener('pointerleave', () => frames.style.removeProperty('--frame'));
}

const viewer = $('#viewer'), list = $('#list'), frame = $<HTMLIFrameElement>('iframe');
let place = 0;
function route() {
  const at = DESIGNS.findIndex(({ id }) => id === location.hash.slice(1));
  const open = at >= 0;
  if (open && viewer.hidden) place = scrollY;
  viewer.hidden = !open;
  list.hidden = open;
  document.title = open ? `${DESIGNS[at].name}, a look for Herald` : 'Ten looks for Herald';
  if (!open) { frame.removeAttribute('src'); scrollTo(0, place); return; }
  const { id, name, from } = DESIGNS[at];
  const near = (step: number) => `#${DESIGNS[(at + step + DESIGNS.length) % DESIGNS.length].id}`;
  $('#viewer b').textContent = name;
  $('#viewer span').textContent = from ? `Combines ${from}` : '';
  $<HTMLAnchorElement>('.before').href = near(-1);
  $<HTMLAnchorElement>('.after').href = near(1);
  frame.title = name;
  // Replacing the page, rather than adding to its history, keeps the Back button on this page's own steps.
  const next = `${id}.html`;
  if (frame.contentWindow && frame.src) frame.contentWindow.location.replace(new URL(next, location.href)); else frame.src = next;
}
// GitHub does not allow itself inside a frame, so links that leave open in a new tab.
frame.addEventListener('load', () => { for (const link of frame.contentDocument?.querySelectorAll<HTMLAnchorElement>('a[href^="http"]') ?? []) { link.target = '_blank'; link.rel = 'noopener'; } });
addEventListener('hashchange', route);
route();
document.documentElement.dataset.ready = 'true';
