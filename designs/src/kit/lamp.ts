import { ease, still, touch } from './motion.js';
import { pointer } from './stage.js';

/**
 * A lamp that follows the pointer or the keyboard focus. Without either, as on a phone, it rests where `rest` says.
 * Every element given gets --lx and --ly: the lamp's place, measured from that element's own corner.
 */
export function createLamp(reach: number, elements: HTMLElement[], rest: () => { x: number; y: number }) {
  const lamp = { x: -reach, y: innerHeight * .4, reach };
  const goal = { x: lamp.x, y: lamp.y };
  let held = true;
  let busy = !still;
  const aim = (x: number, y: number) => { if (!busy) { goal.x = x; goal.y = y; held = false; } };
  if (!touch) addEventListener('pointermove', () => aim(pointer.px, pointer.py), { passive: true });
  else {
    addEventListener('pointerdown', event => aim(event.clientX, event.clientY), { passive: true });
    addEventListener('scroll', () => { held = true; }, { passive: true });
  }
  addEventListener('focusin', event => {
    const target = event.target as HTMLElement;
    if (!target.matches(':focus-visible')) return;
    const box = target.getBoundingClientRect();
    aim(box.left + box.width / 2, box.top + box.height / 2);
  });
  if (busy) setTimeout(() => { busy = false; }, 1900);

  let last = performance.now();
  const after: (() => void)[] = [];
  function step(now: number) {
    const dt = Math.min((now - last) / 1000, .05);
    last = now;
    if (held) Object.assign(goal, rest());
    lamp.x = still ? goal.x : ease(lamp.x, goal.x, busy ? 2.6 : 11, dt);
    lamp.y = still ? goal.y : ease(lamp.y, goal.y, busy ? 2.6 : 11, dt);
    // Read every position first, then write, so the browser measures the page only once.
    const boxes = elements.map(element => element.getBoundingClientRect());
    elements.forEach((element, i) => {
      const box = boxes[i];
      if (box.bottom < -reach || box.top > innerHeight + reach) return;
      element.style.setProperty('--lx', `${(lamp.x - box.left).toFixed(1)}px`);
      element.style.setProperty('--ly', `${(lamp.y - box.top).toFixed(1)}px`);
    });
    after.forEach(run => run());
    if (!still) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
  if (still) for (const event of ['scroll', 'resize', 'pointermove', 'focusin']) addEventListener(event, () => requestAnimationFrame(step), { passive: true });
  return Object.assign(lamp, { onStep: (run: () => void) => void after.push(run) });
}
