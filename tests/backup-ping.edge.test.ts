import assert from 'node:assert/strict';
import { describe, test, type TestContext } from 'node:test';
import { until } from './fake-discord.js';
import { fakeTelegram } from './fake-telegram.js';
import { alertsIn, flag, settled, watchedServer } from './harness.js';
import { Random } from './random.js';

const MINUTE = 60_000;
const HIGH = 'free nitro https://dlscord-gift.com/x';
const MINE = "I'll take care of it";
const BACK = 'Hand it back';

async function setup(t: TestContext, admins = 2, options = {}) {
  const world = await watchedServer(t, options);
  const people = Array.from({ length: admins }, (_, i) => world.fake.member(`Admin${i}`));
  world.store.set('admins', people.map(person => person.id));
  const start = Date.now();
  let clock = start;
  world.fake.now = () => clock;
  return Object.assign(world, {
    people,
    set: (ms: number) => { clock = start + ms; },
    at: async (ms: number) => { clock = start + ms; await world.bot.tick(); await world.bot.idle(); },
    pings: () => world.fake.messagesIn(world.staff).filter(message => /nobody has taken/i.test(message.content)),
  });
}

test('comes at exactly 10 minutes, not a moment before', async t => {
  const { sam, rides, at, pings, ...world } = await setup(t);
  await flag(world, sam, rides, HIGH);
  await at(10 * MINUTE - 1);
  assert.equal(pings().length, 0);
  await at(10 * MINUTE);
  assert.equal(pings().length, 1);
});

test('someone taking it in the last second stops the ping', async t => {
  const { sam, helper, rides, at, set, pings, fake, bot, ...world } = await setup(t);
  const { post } = await flag({ fake, bot, ...world }, sam, rides, HIGH);
  set(10 * MINUTE);
  await Promise.all([fake.click(helper, post, MINE), settled(fake, bot)]);
  await at(10 * MINUTE + 1);
  assert.equal(pings().length, 0);
});

describe('at scale', () => {
  test('40 alerts and 25 admins: every alert is pinged once, and each admin looked up once', async t => {
    const { fake, bot, rides, people, at, pings } = await setup(t, 25);
    for (let i = 0; i < 40; i++) fake.post(fake.member(`Raider${i}`), rides, HIGH);
    await settled(fake, bot);
    const before = fake.sent('GET', /members/).length;
    await at(10 * MINUTE);
    await at(11 * MINUTE);
    assert.equal(pings().length, 40);
    assert.equal(new Set(pings().map(ping => ping.message_reference.message_id)).size, 40);
    for (const ping of pings()) assert.deepEqual(new Set(ping.allowed_mentions.users), new Set(people.map(person => person.id)));
    assert.equal(fake.sent('GET', /members/).length - before, 25);
  });

  test('still reaches everyone when Discord limits it', async t => {
    const { fake, bot, rides, staff, at, pings } = await setup(t, 3);
    for (let i = 0; i < 8; i++) fake.post(fake.member(`Raider${i}`), rides, HIGH);
    await settled(fake, bot);
    const limits = [fake.limit('GET', /members/, 0, 0.2), fake.limit('POST', new RegExp(`/channels/${staff}/messages`), 3, 0.2)];
    await at(10 * MINUTE);
    assert.ok(limits[0].denied);
    assert.equal(pings().length, 8);
  });
});

test('taking an alert while earlier pings are held up stops its ping', async t => {
  const { fake, bot, helper, store, rides, staff, set, pings } = await setup(t);
  for (let i = 0; i < 3; i++) fake.post(fake.member(`Raider${i}`), rides, HIGH);
  await settled(fake, bot);
  const limit = fake.limit('POST', new RegExp(`/channels/${staff}/messages`), 0, 0.5);
  set(10 * MINUTE);
  const round = bot.tick();
  await until(() => limit.denied, 'the first ping to be held up');
  store.claim(3, helper.id);
  await round;
  await bot.idle();
  assert.equal(pings().length, 2);
});

describe('when something fails', () => {
  test('an admin who cannot be looked up is pinged anyway', async t => {
    const { fake, sam, rides, people, at, pings, ...world } = await setup(t, 2, { expectErrors: true });
    await flag({ fake, ...world }, sam, rides, HIGH);
    fake.fail('GET', /members/, 500, 0);
    await at(10 * MINUTE);
    assert.deepEqual(pings()[0].allowed_mentions.users, people.map(person => person.id));
  });

  test('is tried until it works, and then stays quiet, over several restarts', async t => {
    const world = await setup(t, 2, { expectErrors: true });
    const { fake, sam, rides, staff, at, pings } = world;
    await flag(world, sam, rides, HIGH);
    fake.fail('POST', new RegExp(`/channels/${staff}/messages`), 503, 0);
    await at(10 * MINUTE);
    await world.restart();
    await at(11 * MINUTE);
    assert.equal(pings().length, 0);
    fake.recover();
    await at(12 * MINUTE);
    await world.restart();
    await at(13 * MINUTE);
    assert.equal(pings().length, 1);
  });

  test('a ping Discord saved but whose answer was lost is not repeated', async t => {
    const world = await setup(t, 2, { expectErrors: true });
    const { fake, sam, rides, staff, at, pings } = world;
    await flag(world, sam, rides, HIGH);
    fake.fail('POST', new RegExp(`/channels/${staff}/messages`), 500, 0, 1, { afterwards: true });
    await at(10 * MINUTE);
    await at(11 * MINUTE);
    assert.equal(pings().length, 1);
  });

  test('still pings when the alert post was deleted', async t => {
    const world = await setup(t);
    const { fake, sam, rides, at, pings } = world;
    const { post } = await flag(world, sam, rides, HIGH);
    fake.remove(post.id);
    await at(10 * MINUTE);
    assert.equal(pings().length, 1);
  });
});

test('any order of claims, hand-backs and minutes pings at most once, and never while someone has it', async t => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const random = new Random(seed);
    const world = await setup(t);
    const { fake, bot, store, helper, sam, rides, staff, at, pings } = world;
    await flag(world, sam, rides, HIGH);
    for (let minute = 1; minute <= 25; minute++) {
      if (random.chance(0.3)) await fake.click(helper, alertsIn(fake, staff)[0], store.alert(1)!.status === 'open' ? MINE : BACK);
      await settled(fake, bot);
      const before = pings().length, taken = store.alert(1)!.status !== 'open';
      await at(minute * MINUTE);
      if (taken || minute < 10) assert.equal(pings().length, before, `[seed ${seed}] minute ${minute}`);
      else assert.equal(pings().length, 1, `[seed ${seed}] minute ${minute}`);
    }
  }
});

test('Telegram never says nobody has it while someone does, and still hears when they hand it back', async t => {
  const telegram = await fakeTelegram(t);
  const { sam, helper, rides, at, ...world } = await setup(t, 1, { telegram: telegram.config, expectErrors: true });
  const { post } = await flag(world, sam, rides, HIGH);
  telegram.next.push({ status: 500 });
  await at(10 * MINUTE);
  await world.fake.click(helper, post, MINE);
  for (const minute of [11, 12, 20]) await at(minute * MINUTE);
  const late = () => telegram.delivered.filter(text => /nobody has taken/i.test(text)).length;
  assert.equal(late(), 0);
  await world.fake.click(helper, post, BACK);
  for (const minute of [21, 22]) await at(minute * MINUTE);
  assert.equal(late(), 1);
});

for (const claimed of [false, true]) {
  test(`trial mode clears a ping that is still waiting${claimed ? ', also while someone has the alert' : ''}`, async t => {
    const { sam, helper, rides, at, pings, ...world } = await setup(t, 1, { expectErrors: true });
    const { fake, store } = world;
    const { post } = await flag(world, sam, rides, HIGH);
    fake.fail('POST', /messages/, 403, 50013);
    await at(10 * MINUTE);
    if (claimed) await fake.click(helper, post, MINE);
    store.set('trial', true);
    await at(11 * MINUTE);
    fake.recover();
    store.set('trial', false);
    if (claimed) await fake.click(helper, post, BACK);
    for (const minute of [12, 13]) await at(minute * MINUTE);
    assert.equal(pings().length, 0);
  });
}

test('a replaced staff channel gets the alert and the ping', async t => {
  const { sam, rides, at, people, ...world } = await setup(t);
  const { fake, store, staff, staffRole } = world;
  await flag(world, sam, rides, HIGH);
  const replacement = fake.channel('new-staff');
  await fake.delivered();
  fake.deleteChannel(staff);
  store.set('staffChannelId', replacement);
  for (const minute of [10, 11, 12]) await at(minute * MINUTE);
  const [alert, ping, ...rest] = fake.messagesIn(replacement);
  assert.equal(rest.length, 0);
  assert.match(alert.embeds[0].title, /HIGH/);
  assert.doesNotMatch(alert.content ?? '', new RegExp(staffRole), 'only the admins are pinged');
  assert.ok(people.every(person => ping.content.includes(`<@${person.id}>`)));
  assert.equal(ping.message_reference?.message_id, alert.id);
});

test('with the staff channel gone and no new one yet, keeps trying', async t => {
  const { sam, rides, at, ...world } = await setup(t, 2, { expectErrors: true });
  const { fake, store, staff } = world;
  await flag(world, sam, rides, HIGH);
  fake.deleteChannel(staff);
  for (const minute of [10, 11]) await at(minute * MINUTE);
  const replacement = fake.channel('new-staff');
  await fake.delivered();
  store.set('staffChannelId', replacement);
  await at(12 * MINUTE);
  assert.equal(fake.messagesIn(replacement).length, 2);
});
