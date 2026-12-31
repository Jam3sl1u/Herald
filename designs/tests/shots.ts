// Takes screenshots down a page: node tests/shots.ts <page> [desktop|phone|still] [0,0.25,0.5 ...]
import { mkdirSync } from 'node:fs';
import { chromium, devices, GL, serve } from './browser.ts';

const [page = 'counterfeit', kind = 'desktop', at = '0,0.25,0.5,0.75,1', wait = '1400'] = process.argv.slice(2);
mkdirSync('shots', { recursive: true });
const { url, close } = await serve();
const browser = await chromium.launch({ args: GL });
await Promise.all(page.split('+').map(async (name: string) => {
  const context = await browser.newContext(kind === 'phone' ? devices['iPhone 13'] : { viewport: { width: 1440, height: 900 }, reducedMotion: kind === 'still' ? 'reduce' : 'no-preference' });
  const tab = await context.newPage();
  tab.on('console', (message: any) => { if (['error', 'warning'].includes(message.type()) && !/GPU stall|GL Driver|swiftshader/i.test(message.text())) console.log(`${name}: ${message.text().slice(0, 400)}`); });
  tab.on('pageerror', (error: Error) => console.log(`${name}: ${error.stack?.slice(0, 500)}`));
  await tab.goto(`${url}/${name}.html`);
  await tab.waitForSelector('html[data-ready]', { timeout: 20_000 }).catch(() => console.log(`${name}: never ready`));
  await tab.waitForTimeout(2200);
  for (const place of at.split(',')) {
    await tab.evaluate((part: number) => scrollTo(0, part * (document.documentElement.scrollHeight - innerHeight)), Number(place));
    await tab.waitForTimeout(Number(wait));
    await tab.screenshot({ path: `shots/${name}-${kind}-${place}.png` });
  }
  const size = await tab.evaluate(() => [document.documentElement.scrollWidth, innerWidth, document.documentElement.scrollHeight]);
  if (size[0] > size[1]) console.log(`${name}: wider than the screen (${size[0]} > ${size[1]})`);
  console.log(`${name}: height ${size[2]}`);
}));
await browser.close();
await close();
