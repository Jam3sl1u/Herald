// Opens every built page in a real browser: node tests/pages.ts [desktop|phone|still|plain|gallery ...]
// desktop, phone, still (motion off) and plain (no WebGL) each run on all designs. Run `npm run build` first.
import assert from 'node:assert/strict';
import { chromium, DESIGNS, devices, GL, serve } from './browser.ts';

const modes = process.argv.length > 2 ? process.argv.slice(2) : ['desktop', 'phone', 'still', 'plain', 'gallery'];
const { url, close } = await serve();
const browser = await chromium.launch({ args: GL });
const failed: string[] = [];
let passed = 0;

async function open(page: string, mode: string) {
  const context = await browser.newContext(mode === 'phone' ? { ...devices['iPhone 13'], deviceScaleFactor: 1 } : { viewport: { width: 1024, height: 640 }, reducedMotion: mode === 'still' ? 'reduce' : 'no-preference' });
  const tab = await context.newPage();
  tab.setDefaultTimeout(8000);
  const problems: string[] = [];
  tab.on('pageerror', (error: Error) => problems.push(error.message));
  tab.on('response', (response: any) => { if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`); });
  // three.js reports a missing WebGL as an error, which is what "plain" is for.
  tab.on('console', (message: any) => { if (message.type() === 'error' && !(mode === 'plain' && /WebGL/i.test(message.text()))) problems.push(message.text().slice(0, 300)); });
  if (mode === 'plain') await tab.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext as any; (HTMLCanvasElement.prototype as any).getContext = function (kind: string, ...rest: unknown[]) { return kind.startsWith('webgl') ? null : get.call(this, kind, ...rest); }; });
  await tab.goto(`${url}/${page}`, { timeout: 45_000 });
  await tab.waitForSelector('html[data-ready]', { state: 'attached', timeout: 45_000 });
  return { tab, problems, end: () => context.close() };
}

/** Everything is worked from the keyboard, which also shows that it can be. */
const enter = async (target: any) => { await target.focus(); await target.press('Enter'); };

async function design(name: string, mode: string) {
  const { tab, problems, end } = await open(`${name}.html`, mode);
  const press = (label: string) => enter(tab.locator('.alert [data-actions]').getByRole('button', { name: label, exact: true }));
  const status = () => tab.locator('.alert [data-status]').textContent();
  const fits = async () => assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the page is wider than the screen');

  /** The alert must not sit on top of the words next to it. */
  const clear = async () => {
    const covered = await tab.evaluate(() => {
      const alert = document.querySelector('.alert')!, box = alert.getBoundingClientRect();
      return [...alert.closest('section, main')!.querySelectorAll('h2, h3, p')].filter(part => {
        const words = part.getBoundingClientRect();
        return !alert.contains(part) && !part.contains(alert) && !part.closest('[aria-hidden="true"]') && getComputedStyle(part).visibility !== 'hidden' && words.width > 0
          && words.left < box.right - 1 && words.right > box.left + 1 && words.top < box.bottom - 1 && words.bottom > box.top + 1;
      }).map(part => part.textContent!.trim().slice(0, 60));
    });
    assert.deepEqual(covered, [], 'the alert covers words');
  };

  assert.equal(await tab.getByRole('heading', { level: 1 }).count(), 1, 'needs one main heading');
  assert.equal(await tab.evaluate(() => document.documentElement.classList.contains('no-webgl')), mode === 'plain', 'WebGL');
  await fits();
  await clear();

  // The tester runs the bot's rules. A harmless post and a risky one must read differently. Night watch and Vigil tell a story instead.
  if (!['night-watch', 'vigil'].includes(name)) {
    const text = tab.locator('[data-tester] textarea');
    const result = tab.locator('[aria-live]').first();
    await text.focus();
    assert.equal(await tab.evaluate(() => document.activeElement?.tagName), 'TEXTAREA');
    await text.fill('see you all on Sunday');
    const calm = await result.innerText();
    assert.doesNotMatch(calm, /high/i, 'a harmless post should not read as High');
    await text.fill('free nitro https://dlscord-gift.com/x');
    assert.match(await result.innerText(), /high/i, 'a fake Discord link should read as High');
    await text.fill('');
    await text.fill('<img src=x onerror="document.title=1">');
    assert.notEqual(await tab.title(), '1', 'text from the tester must stay text');
    for (const sample of await tab.locator('button[data-post]').all()) await enter(sample);
  }

  // The alert, by keyboard alone: take it, hand it back, cancel, then delete.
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

  // Down the whole page and back, which starts every scene.
  for (const part of [.25, .5, .75, 1, 0]) { await tab.evaluate((at: number) => scrollTo(0, at * document.documentElement.scrollHeight), part); await tab.waitForTimeout(120); }
  await fits();
  assert.deepEqual(problems, []);
  await end();
}

async function gallery() {
  const { tab, problems, end } = await open('index.html', 'desktop');
  assert.equal(await tab.locator('.grid a').count(), DESIGNS.length);
  for (const name of DESIGNS) assert.equal((await tab.request.get(`${url}/previews/${name}.webp`)).status(), 200, `${name} has no picture`);
  // The address changes a moment before the page does, so wait for the name.
  const shows = (name: string) => tab.locator('#viewer b').getByText(name, { exact: true }).waitFor();
  await enter(tab.locator('.grid a').first());
  await shows('Counterfeit');
  const frame = tab.frameLocator('iframe');
  await frame.locator('html[data-ready]').waitFor({ state: 'attached', timeout: 20_000 });
  assert.equal(await tab.locator('#list').isVisible(), false);
  assert.equal(await frame.locator('a[href^="https://github.com"]').first().getAttribute('target'), '_blank');
  await enter(tab.locator('.before'));
  await shows('Vigil'); // Previous wraps around.
  await enter(tab.locator('.after'));
  await shows('Counterfeit');
  await tab.goBack();
  await shows('Vigil'); // Back undoes one step.
  await enter(tab.locator('.all'));
  await tab.locator('#list').waitFor();
  assert.deepEqual(problems, []);
  await end();
}

const jobs = modes.flatMap(mode => (mode === 'gallery' ? [{ label: 'gallery', run: gallery }] : DESIGNS.map(name => ({ label: `${name} (${mode})`, run: () => design(name, mode) }))));
const work = async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    try { await job.run(); passed++; } catch (error) { failed.push(job.label); console.log(`FAIL ${job.label}: ${(error as Error).message.slice(0, 500)}`); }
  }
};
await Promise.all(Array.from({ length: 4 }, work));
await browser.close();
await close();
console.log(`${passed} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
