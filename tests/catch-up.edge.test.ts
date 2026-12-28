import assert from 'node:assert/strict';
import { describe, test, type TestContext } from 'node:test';
import { until } from './fake-discord.js';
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
  assert.ok(performance.now() - started < 5000, `${Math.round(performance.now() - started)} ms`);
});
