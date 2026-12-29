import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';

// Uses the Playwright already on this machine, so that it matches the installed browser.
const { chromium, devices } = createRequire(import.meta.url)('playwright');
export { chromium, devices };

/** Draws 3D without a graphics card, as on a test server. */
export const GL = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

export const DESIGNS = ['counterfeit', 'counterweight', 'blazon', 'pneumatic', 'night-watch', 'tidings', 'true-colors', 'marble-run', 'lantern', 'vigil'];

/** Serves the built pages on a free port. */
export async function serve() {
  const { preview } = await import('vite');
  const server = await preview({ root: new URL('..', import.meta.url).pathname, preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
  return { url: `http://127.0.0.1:${(server.httpServer.address() as AddressInfo).port}`, close: () => server.close() };
}
