// Makes the pictures on the gallery page: node tests/previews.ts [name ...]
// Each one stacks five places on a page, so that the gallery can flip through them.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium, DESIGNS, GL, serve } from './browser.ts';

const PLACES: Record<string, number[]> = {
  counterfeit: [0, .18, .33, .62, 1], counterweight: [0, .16, .45, .6, 1], blazon: [0, .14, .42, .56, 1], pneumatic: [0, .2, .4, .62, 1], 'night-watch': [0, .12, .45, .72, 1],
  tidings: [0, .21, .6, .825, 1], 'true-colors': [0, .2, .4, .62, 1], 'marble-run': [0, .2, .37, .56, 1], lantern: [0, .2, .4, .62, 1], vigil: [0, .135, .275, .693, 1],
};
const wanted = process.argv.length > 2 ? process.argv.slice(2) : DESIGNS;
mkdirSync('public/previews', { recursive: true });
const { url, close } = await serve();
const browser = await chromium.launch({ args: GL });
await Promise.all(wanted.map(async (name: string) => {
  const tab = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await tab.goto(`${url}/${name}.html`);
  await tab.waitForSelector('html[data-ready]', { timeout: 40_000 });
  await tab.waitForTimeout(3500);
  const shots: string[] = [];
  for (const place of PLACES[name]) {
    await tab.evaluate((part: number) => scrollTo(0, part * (document.documentElement.scrollHeight - innerHeight)), place);
    await tab.waitForTimeout(place ? 3000 : 500);
    shots.push((await tab.screenshot()).toString('base64'));
  }
  await tab.goto('about:blank');
  const picture = await tab.evaluate(async (all: string[]) => {
    const canvas = document.createElement('canvas');
    canvas.width = 960; canvas.height = 600 * all.length;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    for (const [i, shot] of all.entries()) { const image = new Image(); image.src = `data:image/png;base64,${shot}`; await image.decode(); ctx.drawImage(image, 0, i * 600, 960, 600); }
    return canvas.toDataURL('image/webp', .82).split(',')[1];
  }, shots);
  writeFileSync(`public/previews/${name}.webp`, Buffer.from(picture, 'base64'));
  await tab.close();
}));
await browser.close();
await close();
