import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger, SplitText);
export { gsap, ScrollTrigger, SplitText };

/** True when the visitor asked their device for less motion. Every page then shows its finished state. */
export const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const small = matchMedia('(max-width: 760px)').matches;
export const touch = matchMedia('(hover: none)').matches;

export const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** Moves a value toward its target at the same pace on any screen refresh rate. */
export const ease = (from: number, to: number, speed: number, dt: number) => mix(from, to, 1 - Math.exp(-speed * dt));

/** Smooth scrolling that keeps GSAP's scroll scenes in step. */
export function smoothScroll(): Lenis | null {
  if (still) return null;
  const lenis = new Lenis({ autoRaf: false, anchors: true });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add(time => lenis.raf(time * 1000));
  gsap.ticker.lagSmoothing(0);
  return lenis;
}

/** Waits for the page's own fonts, so that text drawn into 3D scenes uses them. */
export async function fonts(...faces: string[]) {
  await Promise.all(faces.map(face => document.fonts.load(face, 'Herald 0123')));
}

/** Tells the page tests that everything has been drawn once. */
export const ready = () => { document.documentElement.dataset.ready = 'true'; };
