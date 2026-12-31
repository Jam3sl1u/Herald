import { gsap } from 'gsap';
import Lenis from 'lenis';

export { gsap };

/** True when the visitor asked their device for less motion. The page then holds still between scrolls. */
export const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const small = matchMedia('(max-width: 760px)').matches;

export const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** Moves a value toward its target at the same pace on any screen refresh rate. */
export const ease = (from: number, to: number, speed: number, dt: number) => mix(from, to, 1 - Math.exp(-speed * dt));

/** Smooth scrolling, in step with GSAP. */
export function smoothScroll() {
  if (still) return;
  const lenis = new Lenis({ autoRaf: false, anchors: true });
  gsap.ticker.add(time => lenis.raf(time * 1000));
  gsap.ticker.lagSmoothing(0);
}

/** Waits for the page's own fonts, so that text drawn into the 3D scene uses them. If one can't load, the page goes on without it. */
export async function fonts(...faces: string[]) {
  await Promise.allSettled(faces.map(face => document.fonts.load(face, 'Herald 0123')));
}

/** Tells the page tests that everything has been drawn once. */
export const ready = () => { document.documentElement.dataset.ready = 'true'; };
