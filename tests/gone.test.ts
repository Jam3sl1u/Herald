import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { labels } from './fake-discord.js';
import { alertsIn, settled, watchedServer } from './harness.js';

const TEXT = 'Earn $500/week from home, WhatsApp me';
const MINE = "I'll take care of it";
const WARN = 'Send warning';
const DELETE = 'Delete and warn';

async function flagged(t: TestContext) {
  const world = await watchedServer(t);
  const { fake, bot, sam, rides, drivers, staff } = world;
  const copies = [rides, drivers, rides].map(channel => fake.post(sam, channel, TEXT));
  await settled(fake, bot);
  const [post] = alertsIn(fake, staff);
  return Object.assign(world, { copies, post, settle: () => settled(fake, bot) });
}

test('marks one copy that disappears, and keeps Delete and warn', async t => {
  const { fake, helper, sam, post, copies, settle } = await flagged(t);
  fake.remove(copies[1]);
  await settle();
  assert.match(JSON.stringify(post.embeds), /1 already gone/);
  assert.ok(!JSON.stringify(post.embeds).includes(copies[1]));
  assert.deepEqual(labels(post), [DELETE, MINE, 'Open message']);
  const ask = await fake.click(helper, post, DELETE);
  assert.match(ask.followUps[0].content, /Delete 2 copies/);
  await fake.click(helper, ask.followUps[0], 'Yes, delete and warn');
  assert.match(JSON.stringify(post.embeds), /deleted 2 copies/);
  assert.equal(sam.dms.length, 1);
});

test('offers a warning once every copy is gone, but never sends it alone', async t => {
  const { fake, bot, sam, post, copies, rides, settle } = await flagged(t);
  fake.remove(copies[0], copies[2]);
  fake.remove(copies[1]);
  await settle();
  await bot.tick();
  assert.deepEqual(labels(post), [WARN, MINE]);
  assert.match(JSON.stringify(post.embeds), /already gone/i);
  assert.equal(sam.dms.length, 0);
  assert.equal(fake.messagesIn(rides).length, 0);
});

test('sends the warning once, however many people click', async t => {
  const { fake, store, sam, helper, staffRole, post, copies, settle } = await flagged(t);
  const other = fake.member('Other', { roles: [staffRole] });
  for (const copy of copies) fake.remove(copy);
  await settle();
  const asks = [await fake.click(helper, post, WARN), await fake.click(other, post, WARN)];
  assert.match(asks[0].followUps[0].content, /warn/i);
  await Promise.all([fake.click(helper, asks[0].followUps[0], 'Yes, send it'), fake.click(other, asks[1].followUps[0], 'Yes, send it')]);
  assert.equal(sam.dms.length, 1);
  assert.equal(store.alert(1)!.warning, 'sent');
  assert.match(JSON.stringify(post.embeds), /sent a warning/i);
  assert.equal(fake.sent('DELETE', /messages/).length, 0);
});

test('someone who took care of it by deleting in Discord can still warn', async t => {
  const { fake, sam, helper, post, copies, settle } = await flagged(t);
  await fake.click(helper, post, MINE);
  for (const copy of copies) fake.remove(copy);
  await settle();
  assert.deepEqual(labels(post), [WARN, 'Hand it back']);
  await fake.click(helper, (await fake.click(helper, post, WARN)).followUps[0], 'Yes, send it');
  assert.equal(sam.dms.length, 1);
});

test('a warning question never deletes a copy posted afterwards', async t => {
  const { fake, sam, helper, rides, post, copies, settle } = await flagged(t);
  for (const copy of copies) fake.remove(copy);
  await settle();
  const ask = await fake.click(helper, post, WARN);
  fake.post(sam, rides, TEXT);
  await settle();
  const reply = await fake.click(helper, ask.followUps[0], 'Yes, send it');
  assert.match(reply.text, /posted it again/i);
  assert.equal(fake.messagesIn(rides).length, 1);
  assert.equal(sam.dms.length, 0);
  assert.ok(labels(post).includes(DELETE));
});

test('deleting a whole channel counts as its copies being gone', async t => {
  const { fake, store, drivers, copies, settle } = await flagged(t);
  fake.deleteChannel(drivers);
  await settle();
  assert.deepEqual(store.copies(1).filter(copy => copy.removedAt).map(copy => copy.messageId), [copies[1]]);
});

test("Herald's own deletions are not reported as someone else's", async t => {
  const { fake, helper, post, settle } = await flagged(t);
  await fake.click(helper, (await fake.click(helper, post, DELETE)).followUps[0], 'Yes, delete and warn');
  await settle();
  assert.match(JSON.stringify(post.embeds), /deleted 3 copies/);
  assert.doesNotMatch(JSON.stringify(post.embeds), /already gone/);
  assert.deepEqual(labels(post), []);
});

test('ignores deletions of messages that were never flagged', async t => {
  const { fake, sam, rides, settle } = await flagged(t);
  const id = fake.post(sam, rides, 'hello there');
  await settle();
  const before = fake.requests.length;
  fake.remove(id);
  await settle();
  assert.equal(fake.requests.length, before);
});
