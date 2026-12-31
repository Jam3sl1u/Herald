import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { fakeTelegram } from './fake-telegram.js';
import { alertsIn, flag, settled, watchedServer } from './harness.js';

const MINUTE = 60_000;
const HIGH = 'free nitro https://dlscord-gift.com/x';
const MEDIUM = 'Earn $500/week from home, WhatsApp me';
const MINE = "I'll take care of it";
const BACK = 'Hand it back';

async function setup(t: TestContext, options = {}) {
  const telegram = await fakeTelegram(t);
  const world = await watchedServer(t, { telegram: telegram.config, ...options });
  const admins = [world.fake.member('Ann'), world.fake.member('Ben')];
  world.store.set('admins', admins.map(admin => admin.id));
  const start = Date.now();
  let clock = start;
  world.fake.now = () => clock;
  return Object.assign(world, {
    telegram, admins,
    /** Moves the clock to this many minutes after the start, and runs the minute's jobs. */
    at: async (minutes: number) => { clock = start + minutes * MINUTE; await world.bot.tick(); await world.bot.idle(); },
    pings: () => world.fake.messagesIn(world.staff).filter(message => /nobody has taken/i.test(message.content)),
  });
}

test('pings the admin list once, 10 minutes after a high alert nobody took', async t => {
  const world = await setup(t);
  const { sam, rides, admins, telegram, pings, at, fake, staff } = world;
  await flag(world, sam, rides, HIGH);
  await at(9);
  assert.equal(pings().length, 0);
  await at(10);
  const [ping] = pings();
  assert.deepEqual(ping.allowed_mentions.users, admins.map(admin => admin.id));
  for (const admin of admins) assert.ok(ping.content.includes(`<@${admin.id}>`));
  assert.equal(ping.message_reference.message_id, alertsIn(fake, staff)[0].id);
  assert.equal(telegram.received.length, 2);
  assert.match(telegram.received[1].body.text, /nobody has taken/i);
  await at(11);
  await at(30);
  assert.equal(pings().length, 1);
  assert.equal(telegram.received.length, 2);
});

test('counts from when the alert became high', async t => {
  const world = await setup(t);
  const { sam, rides, drivers, pings, at } = world;
  await flag(world, sam, rides, MEDIUM);
  await at(5);
  await flag(world, sam, drivers, MEDIUM);
  await at(14);
  assert.equal(pings().length, 0);
  await at(15);
  assert.equal(pings().length, 1);
});

test('never pings for medium, claimed or deleted alerts, or in trial mode', async t => {
  const world = await setup(t);
  const { fake, bot, store, sam, helper, rides, unwatched, pings, at } = world;
  await flag(world, sam, rides, MEDIUM);
  const { post } = await flag(world, sam, rides, HIGH);
  await fake.click(helper, post, MINE);
  await flag(world, sam, rides, `${HIGH} again`);
  store.markDeleted(3, helper.id, fake.now());
  const id = fake.post(sam, unwatched, 'rude words');
  await fake.click(helper, await fake.menuAction(helper, id, 'Delete and warn'), 'Cancel');
  await settled(fake, bot);
  await at(20);
  assert.equal(pings().length, 0);
});

test('turning trial mode off, or on and off again, does not ping for old alerts', async t => {
  const world = await setup(t, { trial: true });
  const { store, sam, rides, pings, at, telegram } = world;
  await flag(world, sam, rides, HIGH);
  await at(5);
  store.set('trial', false);
  await at(20);
  await flag(world, sam, rides, `${HIGH} two`);
  store.set('trial', true);
  await at(40);
  store.set('trial', false);
  await at(41);
  assert.equal(pings().length, 0);
  assert.equal(telegram.received.length, 1);
});

test('pings right away when someone hands it back after 10 minutes', async t => {
  const world = await setup(t);
  const { fake, sam, helper, rides, pings, at } = world;
  const { post } = await flag(world, sam, rides, HIGH);
  await at(9);
  await fake.click(helper, post, MINE);
  await at(12);
  assert.equal(pings().length, 0);
  await fake.click(helper, post, BACK);
  assert.equal(pings().length, 1);
  await fake.click(helper, post, MINE);
  await fake.click(helper, post, BACK);
  await at(13);
  assert.equal(pings().length, 1);
});

test('handing back before 10 minutes keeps the original deadline', async t => {
  const world = await setup(t);
  const { fake, sam, helper, rides, pings, at } = world;
  const { post } = await flag(world, sam, rides, HIGH);
  await fake.click(helper, post, MINE);
  await at(8);
  await fake.click(helper, post, BACK);
  assert.equal(pings().length, 0);
  await at(10);
  assert.equal(pings().length, 1);
});

test('skips admins who left, and pings staff when nobody is on the list', async t => {
  const world = await setup(t);
  const { store, sam, rides, admins, staffRole, pings, at } = world;
  admins[0].left = true;
  await flag(world, sam, rides, HIGH);
  await at(10);
  assert.deepEqual(pings()[0].allowed_mentions.users, [admins[1].id]);
  store.set('admins', []);
  await flag(world, sam, rides, `${HIGH} two`);
  await at(20);
  assert.deepEqual(pings()[1].allowed_mentions.roles, [staffRole]);
  admins[1].left = true;
  store.set('admins', admins.map(admin => admin.id));
  await flag(world, sam, rides, `${HIGH} three`);
  await at(30);
  assert.deepEqual(pings()[2].allowed_mentions.roles, [staffRole], 'an empty ping would reach nobody');
});

test('tries a failed ping again the next minute, without repeating Telegram', async t => {
  const world = await setup(t, { expectErrors: true });
  const { fake, sam, rides, staff, telegram, pings, at } = world;
  await flag(world, sam, rides, HIGH);
  fake.fail('POST', new RegExp(`/channels/${staff}/messages`), 403, 50013);
  await at(10);
  assert.equal(telegram.received.length, 2);
  fake.recover();
  await at(11);
  await at(12);
  assert.equal(pings().length, 1);
  assert.equal(telegram.received.length, 2);
});

test('pings once at startup when the time passed while Herald was off', async t => {
  const world = await setup(t);
  const { fake, sam, rides, pings } = world;
  await flag(world, sam, rides, HIGH);
  await world.restart(() => { const later = fake.now() + 25 * MINUTE; fake.now = () => later; });
  await world.bot.idle();
  assert.equal(pings().length, 1);
  await world.bot.tick();
  assert.equal(pings().length, 1);
});

test('an admin who was pinged can claim it', async t => {
  const world = await setup(t);
  const { fake, store, sam, rides, admins, at } = world;
  const { post } = await flag(world, sam, rides, HIGH);
  await at(10);
  await fake.click(admins[0], post, MINE);
  assert.equal(store.alert(1)!.claimedBy, admins[0].id);
});
