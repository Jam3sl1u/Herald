import assert from 'node:assert/strict';
import { describe, test, type TestContext } from 'node:test';
import { Bot, createClient } from '../src/bot.js';
import { Store } from '../src/store.js';
import { FakeDiscord, GUILD_ID, until } from './fake-discord.js';
import { alertsIn, settled, watchedServer } from './harness.js';

const MINUTE = 60_000;
const HIGH = 'free nitro https://dlscord-gift.com/x';

/** Runs Herald, stops it for an hour while `during` happens, and starts it again. */
async function offline(t: TestContext, options = {}) {
  const world = await watchedServer(t, options);
  const start = Date.now();
  let clock = start;
  world.fake.now = () => clock;
  await world.bot.tick();
  /** Posts while Herald is off, this many minutes after it stopped. */
  const missed = (channel: string, text: string, minute: number, author = world.sam) => world.fake.post(author, channel, text, { at: start + minute * MINUTE, silent: true });
  const away = async (during: () => void) => {
    await world.restart(() => { during(); clock = start + 60 * MINUTE; });
    await settled(world.fake, world.bot);
  };
  return Object.assign(world, { start, missed, away, setClock: (minute: number) => { clock = start + minute * MINUTE; } });
}

describe('when Discord fails or limits the reading', () => {
  test('still checks channels when the list of threads cannot be loaded', async t => {
    const world = await offline(t, { expectErrors: true });
    const { fake, rides, staff, errors, missed, away } = world;
    fake.fail('GET', /threads\/active/, 500, 0);
    await away(() => missed(rides, HIGH, 10));
    assert.equal(alertsIn(fake, staff).length, 1);
    assert.ok(errors.some(error => /threads/i.test(error)));
  });

  test('waits when limited, and misses nothing', async t => {
    const world = await offline(t);
    const { fake, rides, drivers, staff, missed, away } = world;
    const limits = [fake.limit('GET', /threads\/active/, 0, 0.2), fake.limit('GET', /\/messages$/, 2, 0.2), fake.limit('GET', /members/, 0, 0.2)];
    await away(() => {
      for (let i = 0; i < 350; i++) missed(rides, `chat ${i}`, 1 + i / 100);
      missed(rides, HIGH, 20);
      missed(drivers, `${HIGH} two`, 21);
    });
    assert.equal(alertsIn(fake, staff).length, 2);
    assert.ok(limits[0].denied && limits[2].denied);
  });

  test('a channel that was deleted meanwhile does not stop the others', async t => {
    const world = await offline(t);
    const { fake, rides, drivers, staff, missed, away } = world;
    await away(() => { fake.deleteChannel(rides); missed(drivers, HIGH, 10); });
    assert.equal(alertsIn(fake, staff).length, 1);
  });
});

describe('unusual gaps', () => {
  test('stopping again while catching up starts over next time, without repeats', async t => {
    const world = await offline(t);
    const { fake, rides, staff, missed } = world;
    let release = () => {};
    await world.restart(() => {
      missed(rides, HIGH, 10);
      world.setClock(60);
      fake.hold = new Promise<void>(resolve => { release = resolve; });
    });
    const stopped = world.bot.stop();
    setTimeout(() => release(), 50);
    await stopped;
    fake.hold = undefined;
    await world.restart(() => world.setClock(61));
    await settled(fake, world.bot);
    assert.equal(alertsIn(fake, staff).length, 1);
  });

  test('messages posted live while catching up are checked too, once', async t => {
    const world = await offline(t);
    const { fake, sam, rides, drivers, staff, missed } = world;
    let release = () => {};
    await world.restart(() => {
      missed(rides, HIGH, 58);
      world.setClock(60);
      fake.hold = new Promise<void>(resolve => { release = resolve; });
    });
    const live = [fake.post(sam, drivers, HIGH), fake.post(sam, rides, `${HIGH} other`)];
    release();
    await settled(fake, world.bot);
    assert.equal(alertsIn(fake, staff).length, 2);
    assert.equal(world.store.copies(1).length, 2, 'the live copy joins the missed one');
    assert.ok(live.every(id => world.store.alertForMessage(id)));
  });

  test('ten restarts in a row never alert twice', async t => {
    const world = await offline(t);
    const { fake, sam, rides, staff } = world;
    for (let i = 0; i < 10; i++) {
      fake.post(sam, rides, `${HIGH} ${i}`);
      await settled(fake, world.bot);
      await world.restart();
    }
    await settled(fake, world.bot);
    assert.equal(alertsIn(fake, staff).length, 10);
  });

  test('a clock that jumped back does not break it', async t => {
    const world = await offline(t);
    const { fake, sam, rides, staff } = world;
    await world.restart(() => world.setClock(-600));
    fake.post(sam, rides, HIGH, { at: Date.now() });
    await settled(fake, world.bot);
    assert.equal(alertsIn(fake, staff).length, 1);
  });

  test('two dropped connections in a row lose nothing', async t => {
    const world = await watchedServer(t);
    const { fake, sam, rides, staff } = world;
    await world.bot.tick();
    for (let i = 1; i <= 2; i++) {
      fake.post(sam, rides, `${HIGH} ${i}`, { silent: true });
      fake.drop();
      await until(() => !world.bot.connected, 'the drop to be noticed');
      await until(() => world.bot.connected && alertsIn(fake, staff).length === i, `alert ${i} after connecting again`, 15_000);
      await settled(fake, world.bot);
    }
  });
});

test('a busy day in 20 channels is read in good time', async t => {
  const world = await offline(t);
  const { fake, store, staff, missed, away } = world;
  const channels = Array.from({ length: 20 }, (_, i) => fake.channel(`c${i}`));
  store.watch(channels);
  const started = performance.now();
  await away(() => {
    for (const channel of channels) for (let i = 0; i < 200; i++) missed(channel, `chat ${i} in ${channel}`, 1 + i / 10);
    missed(channels[19], HIGH, 40);
  });
  assert.equal(alertsIn(fake, staff).length, 1);
  // Takes 2 to 5 seconds, depending on the machine.
  assert.ok(performance.now() - started < 15_000, `${Math.round(performance.now() - started)} ms`);
});

describe('when part of the missed time cannot be read', () => {
  /** Restarts after an hour with one missed scam, then makes one of Herald's once-a-minute rounds happen. */
  const start = async (t: TestContext) => {
    const world = await offline(t, { expectErrors: true });
    const round = async (minute: number) => { world.setClock(minute); await world.bot.tick(); await settled(world.fake, world.bot); };
    return Object.assign(world, { round, found: () => alertsIn(world.fake, world.staff).length });
  };
  for (const status of [500, 503]) {
    test(`reads the channel again a minute after a ${status}`, async t => {
      const world = await start(t);
      const { fake, rides, drivers, missed, away, round } = world;
      fake.fail('GET', new RegExp(`channels/${rides}/messages`), status, 0, 1);
      await away(() => { missed(rides, HIGH, 10); missed(drivers, `${HIGH} two`, 11); });
      assert.equal(world.found(), 1, 'the other channel is checked right away');
      await round(61);
      assert.equal(world.found(), 2);
      await round(62);
      assert.equal(world.store.get('lastSeenAt'), world.start + 62 * MINUTE);
    });
  }
  test('keeps the old time until then, even over another restart', async t => {
    const world = await start(t);
    const { fake, rides, missed, away } = world;
    fake.fail('GET', new RegExp(`channels/${rides}/messages`), 500, 0);
    await away(() => missed(rides, HIGH, 10));
    world.setClock(61);
    await world.bot.tick();
    assert.equal(world.store.get('lastSeenAt'), world.start);
    fake.recover();
    await world.restart(() => world.setClock(62));
    await settled(fake, world.bot);
    assert.equal(world.found(), 1);
  });
  test('loads the list of threads again too', async t => {
    const world = await start(t);
    const { fake, rides, missed, away, round } = world;
    const thread = fake.thread(rides, 'plans');
    fake.fail('GET', /threads\/active/, 502, 0, 1);
    await away(() => missed(thread, HIGH, 10));
    await round(61);
    assert.equal(world.found(), 1);
  });
  test('gives up after an hour, so the rest of Herald can go on', async t => {
    const world = await start(t);
    const { fake, rides, missed, away, round } = world;
    fake.fail('GET', new RegExp(`channels/${rides}/messages`), 500, 0);
    await away(() => missed(rides, HIGH, 10));
    for (const minute of [61, 90, 119]) await round(minute);
    assert.equal(world.store.get('lastSeenAt'), world.start);
    for (const minute of [121, 122]) await round(minute);
    assert.equal(world.store.get('lastSeenAt'), world.start + 122 * MINUTE);
  });
  test('a channel Herald may not read holds nothing up', async t => {
    const world = await start(t);
    const { fake, rides, missed, away, round } = world;
    fake.fail('GET', new RegExp(`channels/${rides}/messages`), 403, 50001);
    await away(() => missed(rides, HIGH, 10));
    await round(61);
    assert.equal(world.store.get('lastSeenAt'), world.start + 61 * MINUTE);
  });
});

test('a thread deleted while catching up does not stop the rest', async t => {
  const world = await offline(t);
  const { fake, bot, rides, staff, helper, missed } = world;
  const thread = fake.thread(rides, 'plans');
  const limit = fake.limit('GET', /members/, 0, 0.3);
  await world.restart(() => {
    missed(rides, 'hello', 5, helper);
    missed(thread, `${HIGH} in the thread`, 10);
    missed(rides, HIGH, 20);
    world.setClock(60);
  });
  await until(() => limit.denied, 'the first message');
  fake.dispatch('THREAD_DELETE', { id: thread, guild_id: GUILD_ID, parent_id: rides, type: 11 });
  await settled(fake, world.bot);
  assert.equal(alertsIn(fake, staff).length, 1);
  assert.notEqual(world.bot, bot);
});

describe('when Discord\'s server is unavailable', () => {
  test('at the start, waits for it before catching up', async t => {
    const world = await offline(t);
    const { fake, rides, staff, missed } = world;
    await world.restart(() => { fake.outage(true); missed(rides, HIGH, 10); world.setClock(60); });
    await world.bot.tick();
    assert.equal(world.store.get('lastSeenAt'), world.start);
    fake.outage(false);
    await until(() => alertsIn(fake, staff).length === 1, 'the missed message');
    await settled(fake, world.bot);
    await world.bot.tick();
    assert.equal(world.store.get('lastSeenAt'), world.start + 60 * MINUTE);
  });
  test('for a while, checks what was posted meanwhile', async t => {
    const world = await offline(t);
    const { fake, bot, rides, staff, missed } = world;
    fake.outage(true);
    await settled(fake, bot);
    missed(rides, HIGH, 10);
    world.setClock(20);
    await bot.tick();
    assert.equal(world.store.get('lastSeenAt'), world.start);
    fake.outage(false);
    await settled(fake, bot);
    assert.equal(alertsIn(fake, staff).length, 1);
  });
});

test('a start with the wrong server ID does not mark the time as checked', async t => {
  t.mock.method(console, 'log', () => undefined);
  const fake = await FakeDiscord.start();
  t.after(() => fake.stop());
  const store = new Store(':memory:');
  store.set('lastSeenAt', 5);
  t.mock.method(store, 'close', () => undefined);
  const bot = new Bot({ token: 'token', guildId: '111111111111111111', dbPath: ':memory:', telegram: null }, createClient(fake.options), store);
  await assert.rejects(bot.start(), /DISCORD_GUILD_ID/);
  await bot.stop();
  assert.equal(store.get('lastSeenAt'), 5);
});

describe('a restart in the middle of repeats', () => {
  const TEXT = 'see everyone at the retreat this weekend';
  test('counts the ones from before it', async t => {
    const world = await offline(t);
    const { fake, sam, rides, staff } = world;
    for (const minute of [0, 1]) { world.setClock(minute); fake.post(sam, rides, TEXT); }
    world.setClock(5);
    await world.bot.tick();
    await world.restart();
    world.setClock(6);
    fake.post(sam, rides, TEXT);
    await settled(fake, world.bot);
    assert.equal(alertsIn(fake, staff).length, 1);
    assert.equal(world.store.copies(1).length, 3);
  });
  test('counts ones that already have an alert', async t => {
    const levels = [];
    for (const restarts of [false, true]) {
      const world = await offline(t);
      const { fake, sam, rides, drivers, staff } = world;
      fake.post(sam, rides, 'Earn $500/week from home, WhatsApp me');
      await settled(fake, world.bot);
      world.setClock(5);
      if (restarts) await world.restart();
      fake.post(sam, drivers, 'Earn $500/week from home, WhatsApp me');
      await settled(fake, world.bot);
      levels.push(alertsIn(fake, staff)[0].embeds[0].title);
    }
    assert.equal(levels[0], levels[1]);
  });
  test('does not judge them again by rules that changed since', async t => {
    const world = await offline(t);
    const { fake, sam, rides, staff } = world;
    fake.post(sam, rides, 'so zorbified today');
    await settled(fake, world.bot);
    world.setClock(5);
    await world.bot.tick();
    world.store.addTerm('harmful', 'zorbified', 'high');
    await world.restart();
    await settled(fake, world.bot);
    assert.equal(alertsIn(fake, staff).length, 0);
  });
});
