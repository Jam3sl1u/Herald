import assert from 'node:assert/strict';
import { test } from 'node:test';
import { labels } from './fake-discord.js';
import { alertsIn, flag, settled, watchedServer } from './harness.js';

const ACTION = 'Delete and warn';
const YES = 'Yes, delete and warn';
const RUDE = 'You are all fools';

test('deletes and warns for a message Herald never flagged, in any channel', async t => {
  const { fake, store, sam, helper, unwatched, staff } = await watchedServer(t);
  const id = fake.post(sam, unwatched, RUDE);
  const ask = await fake.menuAction(helper, id, ACTION);
  assert.ok(ask.isPrivate);
  assert.match(ask.text, new RegExp(`Delete this message and warn <@${sam.id}>`));
  assert.equal(store.alert(1), null, 'nothing is saved before confirming');
  await fake.click(helper, ask, YES);
  assert.equal(fake.messagesIn(unwatched).length, 0);
  assert.equal(sam.dms.length, 1);
  assert.match(sam.dms[0].content, /broke the server's rules/);
  assert.doesNotMatch(sam.dms[0].content, /scam|two-factor/);
  const posts = fake.messagesIn(staff);
  assert.equal(posts.length, 1);
  assert.ok(!posts[0].content, 'nobody is pinged');
  const embed = JSON.stringify(posts[0].embeds);
  assert.match(embed, new RegExp(`Flagged by <@${helper.id}>`));
  assert.match(embed, /You are all fools/);
  assert.match(embed, /deleted 1 copy/);
});

test('uses the scam wording when the message also looks like one', async t => {
  const { fake, sam, helper, unwatched } = await watchedServer(t);
  const id = fake.post(sam, unwatched, 'free nitro https://dlscord-gift.com/x');
  await fake.click(helper, await fake.menuAction(helper, id, ACTION), YES);
  assert.match(sam.dms[0].content, /scam or spam/);
});

test('canceling saves nothing', async t => {
  const { fake, store, sam, helper, unwatched, staff } = await watchedServer(t);
  const id = fake.post(sam, unwatched, RUDE);
  await fake.click(helper, await fake.menuAction(helper, id, ACTION), 'Cancel');
  assert.deepEqual([store.alert(1), fake.messagesIn(staff).length, fake.messagesIn(unwatched).length, sam.dms.length], [null, 0, 1, 0]);
});

test('acts on the existing alert when there is one', async t => {
  const world = await watchedServer(t);
  const { fake, store, sam, helper, rides, staff } = world;
  await flag(world, sam, rides, 'crypto, text me');
  const { messageId } = await flag(world, sam, rides, 'crypto, text me');
  const ask = await fake.menuAction(helper, messageId, ACTION);
  assert.match(ask.text, /Delete 2 copies/);
  await fake.click(helper, ask, YES);
  assert.equal(fake.messagesIn(rides).length, 0);
  assert.equal(alertsIn(fake, staff).length, 1);
  assert.equal(store.alert(2), null);
});

test('refuses ordinary members, bots, and an alert someone else has', async t => {
  const world = await watchedServer(t);
  const { fake, store, sam, helper, rides, unwatched, staffRole } = world;
  const other = fake.member('Other', { roles: [staffRole] });
  assert.match((await fake.menuAction(sam, fake.post(helper, unwatched, RUDE), ACTION)).text, /only staff/i);
  const chariot = fake.member('Chariot', { bot: true });
  assert.match((await fake.menuAction(helper, fake.post(chariot, unwatched, RUDE), ACTION)).text, /bot/i);
  assert.match((await fake.menuAction(helper, fake.post(sam, unwatched, RUDE, { webhook: true }), ACTION)).text, /bot/i);
  const { messageId } = await flag(world, sam, rides, 'crypto, text me');
  store.claim(1, other.id);
  const reply = await fake.menuAction(helper, messageId, ACTION);
  assert.match(reply.text, new RegExp(`<@${other.id}> is already taking care`));
  assert.deepEqual(labels(reply.message), []);
});

test('points out when the author is staff, media or an admin, here and on alerts', async t => {
  const world = await watchedServer(t);
  const { fake, store, helper, mediaRole, rides, unwatched } = world;
  const media = fake.member('Media', { roles: [mediaRole] });
  const admin = fake.member('Admin');
  store.set('admins', [admin.id]);
  for (const author of [media, admin]) assert.match((await fake.menuAction(helper, fake.post(author, unwatched, RUDE), ACTION)).text, /part of the team/i);
  const { post } = await flag(world, media, rides, 'crypto, text me');
  assert.match((await fake.click(helper, post, ACTION)).followUps[0].content, /part of the team/i);
});

test('says so when the message is gone before confirming', async t => {
  const { fake, store, sam, helper, unwatched } = await watchedServer(t);
  const id = fake.post(sam, unwatched, RUDE);
  const ask = await fake.menuAction(helper, id, ACTION);
  fake.remove(id);
  assert.match((await fake.click(helper, ask, YES)).text, /already gone/i);
  assert.deepEqual([store.alert(1), sam.dms.length], [null, 0]);
});

test('two people confirming the same message gives one alert and one DM', async t => {
  const { fake, bot, store, sam, helper, staffRole, unwatched } = await watchedServer(t);
  const other = fake.member('Other', { roles: [staffRole] });
  const id = fake.post(sam, unwatched, RUDE);
  const asks = [await fake.menuAction(helper, id, ACTION), await fake.menuAction(other, id, ACTION)];
  await Promise.all([fake.click(helper, asks[0], YES), fake.click(other, asks[1], YES)]);
  await settled(fake, bot);
  assert.equal(sam.dms.length, 1);
  assert.equal(store.alert(2), null);
});

test('keeps the alert, with its buttons, when the message cannot be deleted', async t => {
  const { fake, sam, helper, unwatched, staff } = await watchedServer(t, { expectErrors: true });
  const id = fake.post(sam, unwatched, RUDE);
  fake.fail('DELETE', /messages/, 403, 50013);
  await fake.click(helper, await fake.menuAction(helper, id, ACTION), YES);
  assert.equal(sam.dms.length, 0);
  assert.ok(labels(alertsIn(fake, staff)[0]).includes(ACTION));
});
