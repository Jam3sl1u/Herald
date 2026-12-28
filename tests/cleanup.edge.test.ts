import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, test, type TestContext } from 'node:test';
import { until } from './fake-discord.js';
import { alertsIn, flag, settled, watchedServer } from './harness.js';

const MINUTE = 60_000;
const DAY = 86_400_000;
const TEXT = 'crypto zebra-umbrella, text me';
const HIGH = 'free nitro https://dlscord-gift.com/x';

async function setup(t: TestContext, options = {}) {
  const world = await watchedServer(t, options);
  const start = Date.now();
  let clock = start;
  world.fake.now = () => clock;
  const set = (ms: number) => { clock = start + ms; };
  return Object.assign(world, {
    set,
    at: async (ms: number) => { set(ms); await world.bot.tick(); await world.bot.idle(); },
    raid: async (count: number, text = TEXT) => {
      for (let i = 0; i < count; i++) world.fake.post(world.fake.member(`Raider${i}`), world.rides, text);
      await settled(world.fake, world.bot);
    },
  });
}
const onDisk = (path: string) => readdirSync(dirname(path)).map(name => readFileSync(join(dirname(path), name)).toString('latin1')).join('\n');

test('goes at exactly 30 days, not a moment before', async t => {
  const world = await setup(t);
  await flag(world, world.sam, world.rides, TEXT);
  await world.at(30 * DAY);
  assert.ok(world.store.alert(1));
  await world.at(30 * DAY + 1);
  assert.equal(world.store.alert(1), null);
});

describe('many alerts at once', () => {
  test('are all removed, and none of the newer ones', async t => {
    const world = await setup(t);
    const { fake, bot, store, staff, at, set, raid } = world;
    await raid(120);
    set(5 * DAY);
    const kept = await flag(world, world.sam, world.rides, `${TEXT} kept`);
    await at(31 * DAY);
    assert.deepEqual(alertsIn(fake, staff).map(post => post.id), [kept.post.id]);
    assert.equal(store.alertsSince(0).length, 1);
    assert.ok(!onDisk(bot.config.dbPath).includes('Raider'));
  });

  test("lose their text at once, and don't hold up the other jobs while Discord limits the edits", async t => {
    const world = await setup(t);
    const { fake, bot, store, staff, set, raid } = world;
    await raid(30);
    const admin = fake.member('Ann');
    store.set('admins', [admin.id]);
    set(30 * DAY - 8 * MINUTE);
    await flag(world, world.sam, world.rides, HIGH);
    const limit = fake.limit('PATCH', new RegExp(`/channels/${staff}/messages`), 5, 0.4);
    set(30 * DAY + 1);
    const first = bot.tick();
    await until(() => limit.used >= 5, 'the edits to be held up');
    assert.ok(!onDisk(bot.config.dbPath).includes('zebra'));
    set(30 * DAY + 3 * MINUTE);
    await first;
    await bot.tick();
    assert.ok(fake.messagesIn(staff).some(post => /nobody has taken/i.test(post.content)), 'the backup ping came on time');
    assert.ok(alertsIn(fake, staff).length > 5, 'while the cleanup was still going');
    await until(() => alertsIn(fake, staff).length === 1, 'the cleanup to finish', 10_000);
    await bot.idle();
    assert.equal(store.alertsSince(0).length, 1);
  });
});

test('being stopped in the middle is made up for after the restart', async t => {
  const world = await setup(t, { expectErrors: true });
  const { fake, store, staff, set, raid } = world;
  await raid(20);
  const limit = fake.limit('PATCH', new RegExp(`/channels/${staff}/messages`), 5, 2);
  set(31 * DAY);
  void world.bot.tick();
  await until(() => limit.used >= 5, 'the edits to be held up');
  assert.equal(store.expired(fake.now(), false).length, 0, 'the text is gone already');
  fake.unlimit();
  await world.restart();
  await world.at(32 * DAY + 1);
  assert.equal(alertsIn(fake, staff).length, 0);
  assert.equal(world.store.alertsSince(0).length, 0);
});

for (const button of ["I'll take care of it", 'Delete and warn']) test(`"${button}" on a post that could not be updated says it expired, and changes nothing`, async t => {
  const world = await setup(t, { expectErrors: true });
  const { fake, sam, helper, rides, staff, at } = world;
  const { post, messageId } = await flag(world, sam, rides, TEXT);
  fake.fail('PATCH', new RegExp(post.id), 503, 0);
  await at(31 * DAY);
  fake.recover();
  const before = JSON.stringify(post);
  const click = await fake.click(helper, post, button);
  await settled(fake, world.bot);
  assert.match(click.text, /expired/i);
  assert.equal(JSON.stringify(post), before);
  assert.ok(fake.messagesIn(rides).some(message => message.id === messageId));
  await at(33 * DAY);
  assert.equal(alertsIn(fake, staff).length, 0);
});

test('a copy posted while the old alert is only half removed still alerts staff', async t => {
  const world = await setup(t, { expectErrors: true });
  const { fake, sam, rides, staff, at, set } = world;
  const { post } = await flag(world, sam, rides, TEXT);
  fake.fail('PATCH', new RegExp(post.id), 503, 0);
  // Someone who posts the same thing every 9 minutes keeps one alert going for 30 days.
  world.store.db.prepare('UPDATE alerts SET last_copy_at = ?').run(fake.now() + 30 * DAY);
  set(30 * DAY - 1);
  await at(30 * DAY + 1);
  await flag(world, sam, rides, TEXT);
  assert.equal(alertsIn(fake, staff).length, 2);
});

test('a new copy of an expired message makes a new alert', async t => {
  const world = await setup(t);
  const { fake, bot, sam, rides, staff, at } = world;
  await flag(world, sam, rides, TEXT);
  await at(31 * DAY);
  fake.post(sam, rides, TEXT);
  await settled(fake, bot);
  assert.equal(alertsIn(fake, staff).length, 1);
});
