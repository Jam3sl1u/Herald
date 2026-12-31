import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { labels } from './fake-discord.js';
import { flag, settled, watchedServer } from './harness.js';

const DAY = 86_400_000;
const TEXT = 'crypto zebra-umbrella, text me';

async function setup(t: TestContext, options = {}) {
  const world = await watchedServer(t, options);
  const start = Date.now();
  let clock = start;
  world.fake.now = () => clock;
  return Object.assign(world, { day: async (days: number) => { clock = start + days * DAY; await world.bot.tick(); await world.bot.idle(); } });
}

/** Everything in the database's files, including its log. */
function onDisk(path: string) {
  return readdirSync(dirname(path)).map(name => readFileSync(join(dirname(path), name)).toString('latin1')).join('\n');
}

test('keeps an alert for 29 days and removes it after 30', async t => {
  const world = await setup(t);
  const { store, sam, rides, day } = world;
  const { post, messageId } = await flag(world, sam, rides, TEXT);
  await day(29);
  assert.equal(store.alert(1)!.content, TEXT);
  assert.ok(labels(post).length > 0);
  await day(30.01);
  assert.equal(store.alert(1), null);
  assert.equal(store.alertForMessage(messageId), null);
  assert.match(post.content, /expired/i);
  assert.deepEqual([post.embeds, post.components], [[], []]);
  assert.ok(!JSON.stringify(post).includes('zebra') && !JSON.stringify(post).includes(sam.id));
});

test('leaves nothing in the database files', async t => {
  const world = await setup(t);
  const { store, bot, sam, rides, day } = world;
  await flag(world, sam, rides, TEXT);
  assert.ok(onDisk(bot.config.dbPath).includes('zebra-umbrella'), 'the check must be able to find it');
  await day(31);
  assert.ok(!onDisk(bot.config.dbPath).includes('zebra-umbrella'));
  assert.ok(!onDisk(bot.config.dbPath).includes(sam.id));
  assert.equal(store.alert(1), null);
});

test('expires alerts whatever happened to them, and low ones without a post', async t => {
  const world = await setup(t);
  const { fake, bot, store, sam, helper, rides, day } = world;
  await flag(world, sam, rides, TEXT);
  await flag(world, sam, rides, `${TEXT} two`);
  await flag(world, sam, rides, `${TEXT} three`);
  await flag(world, sam, rides, 'https://bit.ly/3xyz');
  store.claim(1, helper.id);
  store.markDeleted(2, helper.id, fake.now());
  store.setWarning(2, 'sent');
  await settled(fake, bot);
  await day(31);
  assert.deepEqual([1, 2, 3, 4].map(id => store.alert(id)), [null, null, null, null]);
});

test('removes the alert when its post or channel is already gone', async t => {
  const world = await setup(t);
  const { fake, bot, store, sam, rides, staff, day } = world;
  const { post } = await flag(world, sam, rides, TEXT);
  fake.remove(post.id);
  await flag(world, sam, rides, `${TEXT} two`);
  fake.deleteChannel(staff);
  await settled(fake, bot);
  await day(31);
  assert.deepEqual([store.alert(1), store.alert(2)], [null, null]);
});

test('clears the text at once when the post cannot be edited, and finishes the next day', async t => {
  const world = await setup(t, { expectErrors: true });
  const { fake, bot, store, sam, rides, day } = world;
  const first = await flag(world, sam, rides, TEXT);
  const second = await flag(world, sam, rides, `${TEXT} two`);
  fake.fail('PATCH', new RegExp(first.post.id), 403, 50013);
  await day(31);
  assert.deepEqual([store.alert(1)!.content, store.alert(1)!.authorName], [null, null]);
  assert.ok(!onDisk(bot.config.dbPath).includes('zebra-umbrella'));
  assert.equal(store.alert(2), null, 'one failure must not stop the rest');
  assert.match(second.post.content, /expired/i);
  const tries = fake.sent('PATCH', new RegExp(first.post.id)).length;
  await day(31.1);
  assert.equal(fake.sent('PATCH', new RegExp(first.post.id)).length, tries, 'waits for the next day');
  fake.recover();
  await day(32.1);
  assert.equal(store.alert(1), null);
  assert.match(first.post.content, /expired/i);
});

test('an old button explains that the alert expired', async t => {
  const world = await setup(t);
  const { fake, sam, helper, rides, day } = world;
  const { post } = await flag(world, sam, rides, TEXT);
  const id = post.components[0].components[0].custom_id;
  await day(31);
  assert.match((await fake.clickId(helper, post, id)).followUps[0].content, /expired/i);
});
