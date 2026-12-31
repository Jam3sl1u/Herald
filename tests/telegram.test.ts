import assert from 'node:assert/strict';
import { describe, test, type TestContext } from 'node:test';
import { GUILD_ID } from './fake-discord.js';
import { TOKEN, fakeTelegram } from './fake-telegram.js';
import { alertsIn, flag, settled, watchedServer } from './harness.js';

const MINUTE = 60_000;
const HIGH = 'free nitro https://dlscord-gift.com/x';
const MEDIUM = 'Earn $500/week from home, WhatsApp me';

async function setup(t: TestContext, options = {}) {
  const telegram = await fakeTelegram(t);
  const world = await watchedServer(t, { telegram: telegram.config, ...options });
  let clock = Date.now();
  world.fake.now = () => clock;
  return Object.assign(world, { telegram, minute: async (count = 1) => { clock += count * MINUTE; await world.bot.tick(); await world.bot.idle(); } });
}

test('sends one high alert, with a link to the staff post and nothing private', async t => {
  const world = await setup(t);
  const { telegram, sam, rides, staff } = world;
  const { post } = await flag(world, sam, rides, HIGH);
  assert.equal(telegram.received.length, 1);
  const { path, body } = telegram.received[0];
  assert.equal(path, `/bot${TOKEN}/sendMessage`);
  assert.equal(body.chat_id, '-100123');
  assert.match(body.text, /high/i);
  assert.match(body.text, /#rides/);
  assert.match(body.text, /link imitates Discord, Nitro or Steam/);
  assert.ok(body.text.includes(`https://discord.com/channels/${GUILD_ID}/${staff}/${post.id}`));
  for (const secret of ['nitro https', 'dlscord', 'Sam', sam.id]) assert.ok(!body.text.includes(secret), secret);
  await world.minute(2);
  await flag(world, sam, rides, HIGH);
  assert.equal(telegram.received.length, 1);
});

test('sends when an alert rises to high, and nothing for medium', async t => {
  const world = await setup(t);
  const { telegram, sam, rides, drivers } = world;
  await flag(world, sam, rides, MEDIUM);
  assert.equal(telegram.received.length, 0);
  await flag(world, sam, drivers, MEDIUM);
  assert.equal(telegram.received.length, 1);
  assert.match(telegram.received[0].body.text, /#rides and #drivers/);
});

test('sends nothing in trial mode, or for trial alerts after it ends', async t => {
  const world = await setup(t, { trial: true });
  const { telegram, store, sam, rides } = world;
  await flag(world, sam, rides, HIGH);
  store.set('trial', false);
  await flag(world, sam, rides, HIGH);
  await world.minute();
  assert.equal(telegram.received.length, 0);
});

test('sends nothing for a message staff flagged themselves', async t => {
  const { fake, telegram, sam, helper, unwatched } = await setup(t);
  const id = fake.post(sam, unwatched, HIGH);
  await fake.click(helper, await fake.menuAction(helper, id, 'Delete and warn'), 'Yes, delete and warn');
  assert.equal(telegram.received.length, 0);
});

test('works without any Telegram settings', async t => {
  const world = await watchedServer(t);
  const { post } = await flag(world, world.sam, world.rides, HIGH);
  await world.bot.tick();
  assert.doesNotMatch(JSON.stringify(post.embeds), /Telegram/);
});

describe('when Telegram fails', () => {
  test('tries again a minute later', async t => {
    const world = await setup(t, { expectErrors: true });
    const { telegram, sam, rides } = world;
    telegram.next.push('hang up');
    const { post } = await flag(world, sam, rides, HIGH);
    assert.equal(telegram.received.length, 1);
    await world.minute();
    await world.minute();
    assert.equal(telegram.received.length, 2);
    assert.doesNotMatch(JSON.stringify(post.embeds), /Telegram/);
  });

  test('gives up after 3 tries and says so on the alert, without logging anything secret', async t => {
    const world = await setup(t, { expectErrors: true });
    const { telegram, store, sam, rides, errors } = world;
    telegram.next.push({ status: 401 }, { status: 500 }, 'hang up');
    const { post } = await flag(world, sam, rides, HIGH);
    for (let i = 0; i < 4; i++) await world.minute();
    assert.equal(telegram.received.length, 3);
    assert.equal(store.alert(1)!.telegram, 'failed');
    assert.match(JSON.stringify(post.embeds), /Telegram message couldn't be sent/);
    const logs = errors.join('\n');
    assert.match(logs, /HTTP 401/);
    for (const secret of [TOKEN, 'very-secret', '127.0.0.1', 'nitro', 'Sam', sam.id]) assert.ok(!logs.includes(secret), secret);
  });

  test('waits as long as Telegram asks', async t => {
    const world = await setup(t, { expectErrors: true });
    const { telegram, sam, rides } = world;
    telegram.next.push({ status: 429, retryAfter: 150 });
    await flag(world, sam, rides, HIGH);
    await world.minute();
    await world.minute();
    assert.equal(telegram.received.length, 1);
    await world.minute();
    assert.equal(telegram.received.length, 2);
  });

  test('keeps trying after a restart', async t => {
    const world = await setup(t, { expectErrors: true });
    const { telegram, sam, rides } = world;
    telegram.next.push('hang up');
    await flag(world, sam, rides, HIGH);
    await world.restart();
    await world.minute();
    assert.equal(telegram.received.length, 2);
  });

  test('stops trying once the message was deleted', async t => {
    const world = await setup(t, { expectErrors: true });
    const { telegram, store, helper, sam, rides, fake } = world;
    telegram.next.push('hang up');
    await flag(world, sam, rides, HIGH);
    store.markDeleted(1, helper.id, fake.now());
    await world.minute();
    assert.equal(telegram.received.length, 1);
  });
});

test('still tells Telegram when the staff channel is unavailable, once, linking the message itself', async t => {
  const world = await setup(t, { expectErrors: true });
  const { fake, bot, telegram, sam, rides, staff } = world;
  fake.fail('POST', new RegExp(`/channels/${staff}/messages`), 403, 50013);
  const id = fake.post(sam, rides, HIGH);
  await settled(fake, bot);
  assert.equal(telegram.received.length, 1);
  assert.ok(telegram.received[0].body.text.includes(`/${rides}/${id}`));
  fake.recover();
  await world.minute();
  assert.equal(alertsIn(fake, staff).length, 1);
  assert.equal(telegram.received.length, 1);
});

test('/herald status shows how the last Telegram message went', async t => {
  const world = await setup(t, { expectErrors: true });
  const { fake, telegram, sam, rides } = world;
  const admin = fake.member('Boss', { manageServer: true });
  assert.match((await fake.command(admin, 'status')).text, /Telegram: set up\. Nothing sent yet/);
  telegram.next.push({ status: 401 });
  await flag(world, sam, rides, HIGH);
  const { text } = await fake.command(admin, 'status');
  assert.match(text, /The last Telegram message failed \(HTTP 401\)/);
  await world.minute();
  assert.match((await fake.command(admin, 'status')).text, /Telegram: set up\. Last message sent <t:\d+:R>/);
});
