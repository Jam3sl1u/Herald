// Opens the built page in a real browser: node tests/page.ts [desktop|phone|still|plain ...]
// "still" has motion off, and "plain" has no WebGL and no web fonts. Run `npm run build` first.
import assert from 'node:assert/strict';
import { chromium, devices, GL, goTo, serve } from './browser.ts';

const modes = process.argv.length > 2 ? process.argv.slice(2) : ['desktop', 'phone', 'still', 'plain'];
const { url, close } = await serve();
const browser = await chromium.launch({ args: GL });
const failed: string[] = [];
let passed = 0;

async function open(mode: string) {
  const context = await browser.newContext(mode === 'phone' ? { ...devices['iPhone 13'], deviceScaleFactor: 1 } : { viewport: { width: 1024, height: 640 }, reducedMotion: mode === 'still' ? 'reduce' : 'no-preference' });
  const tab = await context.newPage();
  tab.setDefaultTimeout(8000);
  const problems: string[] = [];
  tab.on('pageerror', (error: Error) => problems.push(error.message));
  tab.on('response', (response: any) => { if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`); });
  // The browser reports a missing font and three.js a missing WebGL as errors, which is what "plain" is for.
  tab.on('console', (message: any) => { if (message.type() === 'error' && !(mode === 'plain' && /WebGL|ERR_FAILED/.test(message.text()))) problems.push(message.text().slice(0, 300)); });
  if (mode === 'plain') await tab.route('**/*.woff2', (route: any) => route.abort());
  if (mode === 'plain') await tab.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext as any; (HTMLCanvasElement.prototype as any).getContext = function (kind: string, ...rest: unknown[]) { return kind.startsWith('webgl') ? null : get.call(this, kind, ...rest); }; });
  await tab.goto(url, { timeout: 45_000 });
  await tab.waitForSelector('html[data-ready]', { state: 'attached', timeout: 45_000 });
  return { tab, problems, end: () => context.close() };
}
type Tab = Awaited<ReturnType<typeof open>>['tab'];

const fits = async (tab: Tab) => assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the page is wider than the screen');

const CHECKS: Record<string, (tab: Tab, mode: string) => Promise<void>> = {
  async 'uses its own fonts'(tab, mode) {
    const loaded = await tab.evaluate(() => [...new Set([...document.fonts].filter(font => font.status === 'loaded').map(font => font.family.replaceAll('"', '')))].sort());
    assert.deepEqual(loaded, mode === 'plain' ? [] : ['Assistant Variable', 'Reem Kufi Variable']);
  },

  async 'has one main heading and working links'(tab, mode) {
    assert.equal(await tab.getByRole('heading', { level: 1 }).count(), 1);
    assert.equal(await tab.evaluate(() => document.documentElement.classList.contains('no-webgl')), mode === 'plain', 'WebGL');
    const missing = await tab.evaluate(() => [...document.querySelectorAll('a[href^="#"]')].map(link => link.getAttribute('href')!).filter(href => !document.querySelector(href)));
    assert.deepEqual(missing, [], 'links to places that are not on the page');
    const icon = await tab.locator('link[rel="icon"]').evaluate((link: HTMLLinkElement) => link.href);
    assert.equal((await tab.request.get(icon)).status(), 200, 'the icon is missing');
  },

  async 'works the alert from the keyboard'(tab) {
    const press = async (label: string) => { const button = tab.locator('.alert [data-actions]').getByRole('button', { name: label, exact: true }); await button.focus(); await button.press('Enter'); };
    const status = () => tab.locator('.alert [data-status]').textContent();
    assert.equal(await status(), 'Nobody has taken this yet.');
    await press("I'll take care of it");
    assert.match((await status())!, /You have this one/);
    await press('Delete and warn');
    await press('Cancel');
    assert.match((await status())!, /You have this one/, 'canceling keeps the alert with whoever had it');
    await press('Hand it back');
    assert.equal(await status(), 'Nobody has taken this yet.');
    await press('Delete and warn');
    await press('Delete 4 copies');
    assert.match((await status())!, /4 copies deleted/);
    assert.equal(await tab.evaluate(() => document.activeElement?.textContent), 'Start over', 'focus should stay with the buttons');
    await press('Start over');
    assert.equal(await status(), 'Nobody has taken this yet.');
  },

  async 'tells the story in step with the scroll'(tab) {
    // The sky is eased, so give it time to arrive.
    const tone = (name: string) => tab.waitForSelector(`body[data-tone="${name}"]`, { state: 'attached' });
    const story: [number, string, string][] = [[0, '1:47 am', 'night'], [3, '1:57 am', 'night'], [4, '1:59 am', 'night'], [5, '7:30 am', 'day'], [6, '6:00 pm', 'dusk'], [7, '30 days later', 'night'], [0, '1:47 am', 'night']];
    for (const [moment, time, sky] of story) {
      await goTo(tab, moment);
      await tab.locator('.clock').getByText(time, { exact: true }).waitFor();
      await tone(sky);
      const faint = await tab.evaluate((at: number) => Number((document.querySelectorAll('.beat')[at].firstElementChild as HTMLElement).style.opacity) < 1, moment);
      assert.equal(faint, false, `the words at moment ${moment} are faded`);
    }
  },

  async 'keeps words apart and inside the screen'(tab) {
    for (let moment = 0; moment < 8; moment++) {
      await goTo(tab, moment);
      await tab.waitForTimeout(60);
      await fits(tab);
      const crossed = await tab.evaluate((at: number) => {
        const header = document.querySelector('.top')!.getBoundingClientRect(), beat = document.querySelectorAll('.beat')[at];
        const parts = [...beat.querySelectorAll('h1, h2, p, .tally, .alert, blockquote, .summary, .cta')].filter(part => !part.parentElement!.closest('.alert, blockquote'));
        const boxes = parts.map(part => ({ name: part.textContent!.trim().slice(0, 40), box: part.getBoundingClientRect() }));
        const cross = (a: DOMRect, b: DOMRect) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
        return [
          ...boxes.filter(({ box }) => cross(box, header)).map(({ name }) => `${name} / header`),
          ...boxes.filter(({ box }) => box.left < -1 || box.right > innerWidth + 1).map(({ name }) => `${name} / edge`),
          ...boxes.flatMap((a, i) => boxes.slice(i + 1).filter(b => cross(a.box, b.box)).map(b => `${a.name} / ${b.name}`)),
        ];
      }, moment);
      assert.deepEqual(crossed, [], `moment ${moment}`);
    }
  },
};

await Promise.all(modes.map(async mode => {
  const page = await open(mode).catch((error: Error) => { failed.push(mode); console.log(`FAIL ${mode}, opening the page: ${error.message.slice(0, 600)}`); });
  if (!page) return;
  const { tab, problems, end } = page;
  for (const [name, check] of Object.entries(CHECKS)) {
    try { await check(tab, mode); assert.deepEqual(problems.splice(0), [], 'errors on the page'); passed++; }
    catch (error) { failed.push(name); console.log(`FAIL ${mode}, ${name}: ${(error as Error).message.slice(0, 600)}`); }
  }
  await end();
}));
await browser.close();
await close();
console.log(`${passed} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
