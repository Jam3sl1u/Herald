import assert from 'node:assert/strict';
import { describe, test, type TestContext } from 'node:test';
import { until } from './fake-discord.js';
import { TOKEN, fakeTelegram } from './fake-telegram.js';
import { alertsIn, flag, settled, watchedServer } from './harness.js';
import { Random } from './random.js';

const MINUTE = 60_000;
const HIGH = 'free nitro https://dlscord-gift.com/x';

async function setup(t: TestContext, options = {}) {
  const telegram = await fakeTelegram(t);
  const world = await watchedServer(t, { telegram: telegram.config, expectErrors: true, ...options });
  let clock = Date.now();
  world.fake.now = () => clock;
  telegram.limit.now = () => clock;
  /** Lets minutes pass. Someone takes every alert first, so nothing else is sent about them. */
  const claimAll = () => { for (let id = 1; world.store.alert(id); id++) world.store.claim(id, world.helper.id); };
  return Object.assign(world, { telegram, minute: async (count = 1) => { claimAll(); for (let i = 0; i < count; i++) { clock += MINUTE; await world.bot.tick(); await world.bot.idle(); } } });
}

describe("within Telegram's limit of 20 messages a minute", () => {
  test('a raid of 100 people is reported in full, each once, without hammering', async t => {
    const world = await setup(t);
    const { fake, bot, store, telegram, rides, staff } = world;
    telegram.limit.perMinute = 20;
    for (let i = 0; i < 100; i++) fake.post(fake.member(`Raider${i}`), rides, HIGH);
    await settled(fake, bot);
    await world.minute(12);
    assert.equal(telegram.delivered.length, 100);
    assert.equal(new Set(telegram.delivered).size, 100);
    assert.ok(telegram.received.length < 200, `asked ${telegram.received.length} times`);
    for (let id = 1; id <= 100; id++) assert.equal(store.alert(id)!.telegram, 'sent');
    assert.ok(alertsIn(fake, staff).every(post => !/couldn't be sent/.test(JSON.stringify(post.embeds))));
  });

  test('once told to wait, it asks nothing until then, for any alert', async t => {
    const world = await setup(t);
    const { fake, telegram, rides } = world;
    telegram.next.push({ status: 429, retryAfter: 170 });
    await flag(world, fake.member('One'), rides, HIGH);
    await flag(world, fake.member('Two'), rides, HIGH);
    await world.minute(2);
    assert.equal(telegram.received.length, 1);
    await world.minute();
    assert.equal(telegram.delivered.length, 2);
  });
});

describe('odd answers', () => {
  for (const retryAfter of ['soon', null, -5, {}, 1e12, 0]) test(`a wait of ${JSON.stringify(retryAfter)} does not leave the message stuck`, async t => {
    const world = await setup(t);
    world.telegram.next.push({ status: 429, retryAfter });
    await flag(world, world.sam, world.rides, HIGH);
    await world.minute(61);
    assert.equal(world.telegram.delivered.length, 1);
  });

  for (const raw of ['', '<html>Bad gateway</html>', '[]', 'null', '"text"', '{"parameters":null}', '{']) test(`an error of ${JSON.stringify(raw)} is tried again`, async t => {
    const world = await setup(t);
    world.telegram.next.push({ status: 502, raw });
    await flag(world, world.sam, world.rides, HIGH);
    await world.minute(2);
    assert.equal(world.telegram.delivered.length, 1);
    assert.equal(world.telegram.received.length, 2);
  });

  test('any mix of answers sends at most once, ends in a clear state, and logs nothing secret', async t => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const random = new Random(seed);
      const world = await setup(t);
      const { fake, store, telegram, rides, errors } = world;
      for (let i = 0; i < 6; i++) telegram.next.push(random.pick([{ status: 200 }, { status: 500 }, { status: 401 }, { status: 429, retryAfter: 90 }, 'hang up'] as const));
      for (let i = 0; i < 3; i++) await flag(world, fake.member(`Person${i}`), rides, HIGH);
      await world.minute(15);
      for (let id = 1; id <= 3; id++) assert.match(store.alert(id)!.telegram!, /sent|failed/, `[seed ${seed}]`);
      assert.equal(telegram.delivered.length, [1, 2, 3].filter(id => store.alert(id)!.telegram === 'sent').length, `[seed ${seed}]`);
      for (const secret of [TOKEN, '127.0.0.1', 'nitro', 'Person']) assert.ok(!errors.join('\n').includes(secret), secret);
    }
  });
});

test('a Telegram that never answers holds nothing else up', async t => {
  const world = await setup(t);
  const { fake, store, telegram, helper, rides, staff } = world;
  t.mock.method(AbortSignal, 'timeout', () => { const stop = new AbortController(); setTimeout(() => stop.abort(), 400); return stop.signal; });
  telegram.next.push(...Array.from({ length: 40 }, () => 'never' as const));
  for (let i = 0; i < 10; i++) fake.post(fake.member(`Raider${i}`), rides, HIGH);
  await until(() => alertsIn(fake, staff).length === 10, 'the alerts');
  fake.settle = async () => {};
  await fake.click(helper, alertsIn(fake, staff)[0], "I'll take care of it");
  await until(() => store.alert(1)!.claimedBy, 'the claim');
  await world.bot.idle();
  const started = performance.now();
  await world.minute();
  assert.ok(performance.now() - started < 1200, `one round took ${Math.round(performance.now() - started)} ms for 10 messages`);
});

test('a round that meets an alert still being posted leaves its message for later, so the link is right', async t => {
  const world = await setup(t);
  const { fake, bot, sam, rides, staff, telegram } = world;
  const limit = fake.limit('POST', new RegExp(`/channels/${staff}/messages`), 0, 0.3);
  fake.post(sam, rides, HIGH);
  await until(() => limit.denied, 'the post to be held up');
  // Only this part of the round, as when the alert arrives halfway through one.
  await bot['alerts'].sendTelegrams();
  await settled(fake, bot);
  assert.equal(telegram.delivered.length, 1);
  assert.ok(telegram.delivered[0].includes(alertsIn(fake, staff)[0].id));
});

test('unusual channel names and many channels fit in one message', async t => {
  const world = await setup(t);
  const { fake, bot, store, sam, telegram } = world;
  const channels = Array.from({ length: 30 }, (_, i) => fake.channel(`${'é🎉<b>&'.repeat(12)}${i}`));
  store.watch(channels);
  for (const channel of channels.slice(0, 1)) fake.post(sam, channel, 'Earn $500/week from home, WhatsApp me');
  await settled(fake, bot);
  for (const channel of channels) fake.post(sam, channel, 'Earn $500/week from home, WhatsApp me');
  await settled(fake, bot);
  assert.equal(telegram.delivered.length, 1);
  assert.ok(telegram.delivered[0].length < 4096);
});

test('turning trial mode on drops the messages still waiting', async t => {
  const world = await setup(t);
  const { fake, bot, store, telegram, rides } = world;
  telegram.limit.perMinute = 2;
  for (let i = 0; i < 6; i++) fake.post(fake.member(`Raider${i}`), rides, HIGH);
  await settled(fake, bot);
  assert.equal(telegram.delivered.length, 2);
  store.set('trial', true);
  await world.minute(5);
  store.set('trial', false);
  await world.minute(5);
  assert.equal(telegram.delivered.length, 2);
});

test('with a bad token, every alert says so within 3 minutes', async t => {
  const world = await setup(t);
  const { fake, bot, telegram, rides, staff } = world;
  telegram.next.push(...Array.from({ length: 100 }, () => ({ status: 401 })));
  for (let i = 0; i < 10; i++) fake.post(fake.member(`Raider${i}`), rides, HIGH);
  await settled(fake, bot);
  await world.minute(3);
  assert.equal(alertsIn(fake, staff).filter(post => /couldn't be sent/.test(JSON.stringify(post.embeds))).length, 10);
  assert.equal(telegram.received.length, 30, '3 tries each');
});

test('names the channel, not the title a member gave a thread', async t => {
  const world = await setup(t);
  const { fake, bot, sam, telegram, rides } = world;
  const threads = [fake.thread(rides, 'Sam is awful'), fake.thread(rides, 'and so is Alex')];
  await fake.delivered();
  for (const thread of threads) fake.post(sam, thread, HIGH);
  await settled(fake, bot);
  assert.match(telegram.delivered[0], /in #rides\n/);
  assert.doesNotMatch(telegram.delivered[0], /awful|Alex/);
});
