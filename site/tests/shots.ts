// Takes a picture of each moment in the story: node tests/shots.ts [desktop|phone] [0,1,2.5 ...]
// Motion is off, so the same page always gives the same pictures. Run `npm run build` first.
import { mkdirSync } from 'node:fs';
import { chromium, devices, GL, goTo, serve } from './browser.ts';

const [kind = 'desktop', at = '0,1,2,3,4,5,6,7'] = process.argv.slice(2);
mkdirSync('shots', { recursive: true });
const { url, close } = await serve();
const browser = await chromium.launch({ args: GL });
const context = await browser.newContext({ ...(kind === 'phone' ? devices['iPhone 13'] : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }), reducedMotion: 'reduce' });
const tab = await context.newPage();
await tab.goto(url);
await tab.waitForSelector('html[data-ready]', { state: 'attached' });
for (const moment of at.split(',')) {
  await goTo(tab, Number(moment));
  await tab.waitForTimeout(400);
  await tab.screenshot({ path: `shots/${kind}-${moment}.png` });
}
await browser.close();
await close();
