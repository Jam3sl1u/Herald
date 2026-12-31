import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';

// Uses the Playwright already on this machine, so that it matches the installed browser.
const { chromium, devices } = createRequire(import.meta.url)('playwright');
export { chromium, devices };

/** Draws 3D without a graphics card, as on a test server. */
export const GL = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

/** Serves the built page on a free port. As an "mpa", it answers 404 for a missing file, where Vite would otherwise send the page again. */
export async function serve() {
  const { preview } = await import('vite');
  const server = await preview({ appType: 'mpa', root: new URL('..', import.meta.url).pathname, preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
  return { url: `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}`, close: () => server.close() };
}

/** Scrolls to a moment in the story: 0 is the first, 7 the last, and 1.5 is halfway between two. */
export const goTo = (tab: any, moment: number) => tab.evaluate((at: number) => {
  const beats = [...document.querySelectorAll<HTMLElement>('.beat')];
  const spots = beats.map((beat, i) => beat.offsetTop + (i ? beat.offsetHeight / 2 : innerHeight / 2));
  const i = Math.min(Math.floor(at), beats.length - 2);
  scrollTo(0, spots[i] + (spots[i + 1] - spots[i]) * (at - i) - innerHeight / 2);
}, moment);
