import assert from 'node:assert/strict';
import { describe, test, type TestContext } from 'node:test';
import { DateTime } from 'luxon';
import { summaryDate } from '../src/summary.js';
import { flag, settled, watchedServer } from './harness.js';
import { Random } from './random.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const LOW = 'https://bit.ly/3xyz';
const pacific = (text: string) => DateTime.fromISO(text, { zone: 'America/Los_Angeles' }).toMillis();

// 2026-06-30 is a Tuesday.
async function setup(t: TestContext, options = {}) {
  const world = await watchedServer(t, { at: pacific('2026-06-30T12:00'), ...options });
  const { fake, bot, rides, staff } = world;
  return Object.assign(world, {
    at: async (time: string) => { fake.now = () => pacific(time); await world.bot.tick(); await world.bot.idle(); },
    set: (time: string) => { fake.now = () => pacific(time); },
    /** This many low-risk messages, each from someone else. */
    low: async (count: number) => {
      const ids = Array.from({ length: count }, (_, i) => fake.post(fake.member(`person${i}`), rides, LOW));
      await settled(fake, bot);
      return ids;
    },
    posts: () => fake.messagesIn(staff).map(message => message.content as string),
  });
}
/** How often each message is linked. */
const links = (posts: string[], ids: string[]) => ids.map(id => posts.join('\n').split(id).length - 1);

describe('a summary of several messages', () => {
  test('that stops halfway goes on where it stopped, even much later', async t => {
    const world = await setup(t, { expectErrors: true });
    const { fake, staff, at, low, posts } = world;
    const ids = await low(60);
    fake.fail('POST', new RegExp(`/channels/${staff}/messages`), 503, 0, Infinity, { body: new RegExp(ids[59]) });
    for (let minute = 0; minute < 10; minute++) await at(`2026-06-30T18:0${minute}`);
    const before = posts().length;
    assert.ok(before > 0);
    fake.recover();
    await at('2026-06-30T18:30');
    await at('2026-06-30T18:31');
    assert.deepEqual(new Set(links(posts(), ids)), new Set([1]), 'each item exactly once');
    assert.equal(posts().filter(post => /Daily summary/.test(post)).length, 1);
  });

  test('that is held up by a restart is finished after it', async t => {
    const world = await setup(t, { expectErrors: true });
    const { fake, staff, at, set, low, posts } = world;
    const ids = await low(60);
    fake.fail('POST', new RegExp(`/channels/${staff}/messages`), 503, 0, Infinity, { body: new RegExp(ids[59]) });
    await at('2026-06-30T18:00');
    await world.restart(() => { set('2026-06-30T20:00'); fake.recover(); });
    await world.bot.idle();
    await world.bot.tick();
    assert.deepEqual(new Set(links(posts(), ids)), new Set([1]));
  });

  test('gets through a limit', async t => {
    const { fake, staff, at, low, posts } = await setup(t);
    const ids = await low(120);
    const limit = fake.limit('POST', new RegExp(`/channels/${staff}/messages`), 1, 0.2);
    await at('2026-06-30T18:00');
    assert.ok(limit.denied);
    assert.deepEqual(new Set(links(posts(), ids)), new Set([1]));
    assert.ok(posts().every(post => post.length <= 2000));
  });
});

test('a broken staff channel for three days loses nothing', async t => {
  const world = await setup(t, { expectErrors: true });
  const { fake, staff, at, set, low, posts } = world;
  fake.fail('POST', new RegExp(`/channels/${staff}/messages`), 403, 50013);
  const ids: string[] = [];
  for (const day of ['2026-06-30', '2026-07-01', '2026-07-02']) {
    set(`${day}T12:00`);
    ids.push(...await low(2));
    await at(`${day}T18:00`);
    await at(`${day}T18:01`);
  }
  fake.recover();
  await at('2026-07-02T19:00');
  await at('2026-07-02T19:01');
  assert.deepEqual(links(posts(), ids), ids.map(() => 1));
});

test('waits until Herald has caught up, so late items are in it', async t => {
  const world = await setup(t);
  const { fake, bot, sam, rides, at, set, low, posts } = world;
  await low(1);
  await bot.tick();
  let release = () => {};
  let id = '';
  await world.restart(() => {
    id = fake.post(sam, rides, LOW, { at: pacific('2026-06-30T17:30'), silent: true });
    set('2026-06-30T18:10');
    fake.hold = new Promise<void>(resolve => { release = resolve; });
  });
  await world.bot.tick();
  set('2026-06-30T18:10:30');
  release();
  await settled(fake, world.bot);
  await at('2026-06-30T18:11');
  assert.deepEqual(links(posts(), [id]), [1], 'in the summary of the same day');
  await at('2026-07-01T18:00');
  assert.deepEqual(links(posts(), [id]), [1]);
});

test('leaves out alerts staff flagged or that rose, and links a copy that still exists', async t => {
  const { fake, bot, sam, rides, drivers, at, posts, ...world } = await setup(t);
  const { messageId } = await flag({ fake, bot, ...world }, sam, rides, LOW);
  const second = fake.post(sam, rides, LOW);
  await settled(fake, bot);
  fake.remove(messageId);
  await settled(fake, bot);
  await at('2026-06-30T18:00');
  assert.deepEqual(links(posts(), [messageId, second]), [0, 1]);
});

test('is due for exactly one date at a time, once a day, all through a year', () => {
  const random = new Random(1);
  const dates = new Set<string>();
  let last = '';
  for (let at = pacific('2026-07-01T00:00'); at < pacific('2027-07-01T00:00'); at += random.int(1, 90) * MINUTE) {
    const date = summaryDate(at);
    if (!date) continue;
    assert.ok(date >= last, `${date} came after ${last}`);
    dates.add(last = date);
  }
  assert.equal(dates.size, 365);
  assert.equal((Date.parse(last) - Date.parse('2026-07-01')) / DAY, 364);
});
