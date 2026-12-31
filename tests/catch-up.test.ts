import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { ChannelType } from 'discord.js';
import { until, type Member } from './fake-discord.js';
import { alertsIn, settled, watchedServer } from './harness.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const TEXT = 'Earn $500/week from home, WhatsApp me';

/** Runs Herald for a minute, then stops it. `later` posts while it is off, and moves the clock. */
async function offline(t: TestContext, options = {}) {
  const world = await watchedServer(t, options);
  const { fake } = world;
  const start = Date.now();
  let clock = start;
  fake.now = () => clock;
  await world.bot.tick();
  return Object.assign(world, {
    start,
    /** Restarts Herald `gap` later. Each message is [author, channel, text, time since the stop]. */
    async away(gap: number, messages: [Member, string, string, number][]) {
      const ids: string[] = [];
      await world.restart(() => {
        for (const [author, channel, text, at] of messages) ids.push(fake.post(author, channel, text, { at: start + at, silent: true }));
        clock = start + gap;
      });
      await settled(fake, world.bot);
      return ids;
    },
    advance(ms: number) { clock += ms; },
  });
}

test('checks what was posted while Herald was off', async t => {
  const world = await offline(t);
  const { fake, sam, rides, drivers, staff } = world;
  await world.away(HOUR, [[sam, rides, 'hello', 5 * MINUTE], [sam, rides, TEXT, 10 * MINUTE], [sam, drivers, TEXT, 11 * MINUTE], [sam, rides, TEXT, 40 * MINUTE]]);
  assert.equal(alertsIn(fake, staff).length, 2, 'copies 30 minutes apart are separate');
  assert.equal(world.store.copies(1).length, 2);
});

test('reads more than 100 messages in a channel, in order', async t => {
  const world = await offline(t);
  const { sam, rides } = world;
  const chatter = Array.from({ length: 250 }, (_, i): [Member, string, string, number] => [sam, rides, `chat ${i}`, (i + 1) * 1000]);
  const ids = await world.away(HOUR, [[sam, rides, TEXT, 500], ...chatter, [sam, rides, 'crypto, text me', 30 * MINUTE]]);
  assert.ok(world.store.alertForMessage(ids[0]));
  assert.ok(world.store.alertForMessage(ids.at(-1)!));
  assert.equal(world.store.alert(3), null);
});

test('goes back 24 hours at most', async t => {
  const world = await offline(t);
  const { sam, rides, drivers } = world;
  const [old, recent] = await world.away(48 * HOUR, [[sam, rides, TEXT, 23 * HOUR], [sam, drivers, TEXT, 25 * HOUR]]);
  assert.equal(world.store.alertForMessage(old), null);
  assert.ok(world.store.alertForMessage(recent));
});

test('never flags the same message twice, and joins repeats across the restart', async t => {
  const world = await offline(t);
  const { fake, bot, sam, rides, drivers, staff } = world;
  fake.post(sam, rides, TEXT);
  await settled(fake, bot);
  await world.away(3 * MINUTE, [[sam, drivers, TEXT, 2 * MINUTE]]);
  await world.away(3 * MINUTE, []);
  assert.equal(alertsIn(fake, staff).length, 1);
  assert.equal(world.store.copies(1).length, 2);
});

test('spots repeats spread across channels', async t => {
  const world = await offline(t);
  const { fake, sam, rides, drivers, unwatched, staff } = world;
  world.store.watch([unwatched]);
  const text = 'Please everyone read my story about this';
  await world.away(5 * HOUR, [[sam, rides, text, MINUTE], [sam, drivers, text, 2 * MINUTE], [sam, unwatched, text, 3 * MINUTE], [sam, rides, 'later', 4 * HOUR], [sam, drivers, 'later still', 4.5 * HOUR]]);
  assert.equal(alertsIn(fake, staff).length, 1);
  assert.equal(world.store.copies(1).length, 3);
});

test('looks up join dates, and treats people who left as unknown', async t => {
  const world = await offline(t);
  const { fake, rides } = world;
  const newcomer = fake.member('New', { days: 0.5 });
  const gone = fake.member('Gone', { days: 0.5 });
  gone.left = true;
  const [first, second] = await world.away(HOUR, [[newcomer, rides, 'crypto', MINUTE], [gone, rides, 'crypto', 2 * MINUTE]]);
  assert.deepEqual([world.store.alertForMessage(first)!.level, world.store.alertForMessage(first)!.score], ['medium', 48]);
  assert.deepEqual([world.store.alertForMessage(second)!.joinedAt, world.store.alertForMessage(second)!.score], [null, 30]);
});

test('covers public threads and forum posts, but not private threads or bots', async t => {
  const world = await offline(t);
  const { fake, store, sam, rides, unwatched } = world;
  const forum = fake.channel('questions', { type: ChannelType.GuildForum });
  store.watch([forum]);
  const places = [fake.thread(rides, 'public'), fake.thread(forum, 'post'), fake.thread(rides, 'private', ChannelType.PrivateThread), fake.thread(unwatched, 'elsewhere')];
  const ids = await world.away(HOUR, [...places.map((place, i): [Member, string, string, number] => [sam, place, `${TEXT} ${i}`, MINUTE]), [fake.member('Bot', { bot: true }), rides, TEXT, MINUTE]]);
  assert.deepEqual(ids.map(id => world.store.alertForMessage(id) !== null), [true, true, false, false, false]);
});

test('skips a channel it cannot read, logs it, and continues', async t => {
  const world = await offline(t, { expectErrors: true });
  const { fake, sam, rides, drivers, errors } = world;
  fake.fail('GET', new RegExp(`channels/${rides}/messages`), 403, 50001);
  const [blocked, fine] = await world.away(HOUR, [[sam, rides, TEXT, MINUTE], [sam, drivers, TEXT, MINUTE]]);
  assert.equal(world.store.alertForMessage(blocked), null);
  assert.ok(world.store.alertForMessage(fine));
  assert.match(errors.join(), /50001/);
  assert.ok(!errors.join().includes(rides));
});

test('does not scan old messages on the first launch', async t => {
  const { fake, bot, store, staff } = await watchedServer(t, {
    prepare: (fake, store) => { fake.post(fake.member('Old'), store.watched()[0], TEXT, { at: Date.now() - MINUTE, silent: true }); },
  });
  await settled(fake, bot);
  assert.equal(alertsIn(fake, staff).length, 0);
  assert.equal(fake.sent('GET', /messages/).length, 0);
  await bot.tick();
  assert.ok(store.get('lastSeenAt'));
});

test('keeps the old time until catching up is finished', async t => {
  const world = await offline(t);
  const { fake, start } = world;
  let release = () => {};
  fake.hold = new Promise<void>(resolve => { release = resolve; });
  const restarting = world.away(HOUR, []);
  await until(() => fake.sent('GET', /threads\/active/).length > 0, 'catching up to start');
  void world.bot.tick();
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(world.store.get('lastSeenAt'), start);
  release();
  await restarting;
  await world.bot.tick();
  assert.equal(world.store.get('lastSeenAt'), start + HOUR);
});

test('catches up after losing the connection, without a restart', async t => {
  const world = await offline(t);
  const { fake, bot, sam, rides, staff } = world;
  fake.drop();
  await until(() => !bot.connected, 'Herald to notice');
  world.advance(5 * MINUTE);
  await bot.tick();
  assert.equal(world.store.get('lastSeenAt'), world.start, 'the time must not move while disconnected');
  fake.post(sam, rides, TEXT, { silent: true });
  await until(() => alertsIn(fake, staff).length === 1, 'the missed message', 15_000);
  assert.equal(fake.identifies.length, 2);
});
