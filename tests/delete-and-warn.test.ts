import assert from 'node:assert/strict';
import { describe, test, type TestContext } from 'node:test';
import { labels } from './fake-discord.js';
import { alertsIn, flag, settled, watchedServer } from './harness.js';

const TEXT = 'Earn $500/week from home, WhatsApp me';
const DELETE = 'Delete and warn';
const YES = 'Yes, delete and warn';
const about = (post: any) => JSON.stringify(post.embeds);

/** An alert with a copy in rides, drivers and rides again. */
async function flagged(t: TestContext, options = {}) {
  const world = await watchedServer(t, options);
  const { fake, bot, sam, rides, drivers, staff } = world;
  const copies = [rides, drivers, rides].map(channel => fake.post(sam, channel, TEXT));
  await settled(fake, bot);
  const [post] = alertsIn(fake, staff);
  const left = () => [...fake.messagesIn(rides), ...fake.messagesIn(drivers)].map(m => m.id).filter(id => copies.includes(id));
  return Object.assign(world, { copies, post, left });
}

test('asks first, then deletes every copy and sends one DM', async t => {
  const { fake, store, sam, helper, post, left } = await flagged(t);
  const ask = await fake.click(helper, post, DELETE);
  const question = ask.followUps[0];
  assert.ok(question.flags & 64);
  assert.match(question.content, new RegExp(`Delete 3 copies and warn <@${sam.id}>`));
  assert.equal(left().length, 3, 'nothing is deleted before confirming');
  const result = await fake.click(helper, question, YES);
  assert.deepEqual(left(), []);
  assert.equal(sam.dms.length, 1);
  assert.match(sam.dms[0].content, /\*\*Test Church\*\*[^]*\*\*#rides\*\* and \*\*#drivers\*\*/);
  assert.ok(!sam.dms[0].content.includes('WhatsApp'));
  assert.match(about(post), new RegExp(`<@${helper.id}> deleted 3 copies`));
  assert.match(about(post), /warning was delivered/i);
  assert.deepEqual(labels(post), []);
  assert.deepEqual(labels(result.message), []);
  assert.deepEqual([store.alert(1)!.status, store.alert(1)!.warning], ['deleted', 'sent']);
});

test('canceling changes nothing', async t => {
  const { fake, store, sam, helper, post, left } = await flagged(t);
  const ask = await fake.click(helper, post, DELETE);
  const result = await fake.click(helper, ask.followUps[0], 'Cancel');
  assert.match(result.text, /nothing was changed/i);
  assert.deepEqual([left().length, sam.dms.length, store.alert(1)!.status], [3, 0, 'open']);
  assert.ok(labels(post).includes(DELETE));
});

test('two people confirming at once gives one deletion and one DM', async t => {
  const { fake, sam, helper, staffRole, post, copies } = await flagged(t);
  const other = fake.member('Other', { roles: [staffRole] });
  const asks = [await fake.click(helper, post, DELETE), await fake.click(other, post, DELETE)];
  const results = await Promise.all([fake.click(helper, asks[0].followUps[0], YES), fake.click(other, asks[1].followUps[0], YES)]);
  assert.equal(sam.dms.length, 1);
  assert.equal(fake.sent('DELETE', /messages/).length, copies.length);
  assert.equal(results.filter(result => /already deleted by/.test(result.text)).length, 1);
});

describe('when something goes wrong', () => {
  test('a copy that is already gone counts as deleted', async t => {
    const { fake, sam, helper, post, copies, left } = await flagged(t);
    const ask = await fake.click(helper, post, DELETE);
    fake.fail('DELETE', new RegExp(copies[0]), 404, 10008);
    await fake.click(helper, ask.followUps[0], YES);
    assert.deepEqual(left(), [copies[0]]);
    assert.equal(sam.dms.length, 1);
    assert.match(about(post), /deleted 3 copies/);
  });

  test('copies it may not delete are listed with links, and the DM names only the others', async t => {
    const { fake, sam, helper, drivers, post, copies } = await flagged(t, { expectErrors: true });
    fake.fail('DELETE', new RegExp(`channels/${drivers}/`), 403, 50013);
    await fake.click(helper, (await fake.click(helper, post, DELETE)).followUps[0], YES);
    assert.match(about(post), /deleted 2 copies/);
    assert.match(about(post), /Couldn't delete 1 copy/);
    assert.ok(about(post).includes(copies[1]) && !about(post).includes(copies[0]));
    assert.match(sam.dms[0].content, /#rides/);
    assert.doesNotMatch(sam.dms[0].content, /#drivers/);
  });

  test('if nothing could be deleted, sends no DM and can be tried again', async t => {
    const { fake, store, sam, helper, post, left } = await flagged(t, { expectErrors: true });
    store.claim(1, helper.id);
    fake.fail('DELETE', /messages/, 403, 50013);
    const failed = await fake.click(helper, (await fake.click(helper, post, DELETE)).followUps[0], YES);
    assert.match(failed.text, /couldn't delete/i);
    assert.deepEqual([sam.dms.length, store.alert(1)!.status, store.alert(1)!.claimedBy, store.alert(1)!.warning], [0, 'claimed', helper.id, null]);
    fake.recover();
    await fake.click(helper, (await fake.click(helper, post, DELETE)).followUps[0], YES);
    assert.deepEqual([left().length, sam.dms.length], [0, 1]);
  });

  for (const [why, change] of [['DMs are off', { dmsOff: true }], ['the member left', { left: true }]] as const) {
    test(`says so when ${why}`, async t => {
      const { fake, store, sam, helper, post, left } = await flagged(t);
      Object.assign(sam, change);
      await fake.click(helper, (await fake.click(helper, post, DELETE)).followUps[0], YES);
      assert.equal(left().length, 0);
      assert.equal(store.alert(1)!.warning, 'failed');
      assert.match(about(post), /warning couldn't be delivered/i);
    });
  }

  test('still finishes when the private replies stop working', async t => {
    const { fake, sam, helper, post, left } = await flagged(t, { expectErrors: true });
    const ask = await fake.click(helper, post, DELETE);
    fake.fail('PATCH', /webhooks/, 404, 10015);
    await fake.click(helper, ask.followUps[0], YES);
    assert.deepEqual([left().length, sam.dms.length], [0, 1]);
    assert.match(about(post), /warning was delivered/i);
  });

  test('does not guess when Discord gives no clear answer about the DM', async t => {
    const { fake, store, sam, helper, post } = await flagged(t, { expectErrors: true });
    fake.fail('POST', new RegExp(`channels/${sam.id}1/messages`), 500, 0, 1, { afterwards: true });
    await fake.click(helper, (await fake.click(helper, post, DELETE)).followUps[0], YES);
    assert.equal(sam.dms.length, 1);
    assert.equal(store.alert(1)!.warning, 'unconfirmed');
    assert.match(about(post), /may not have arrived/i);
  });

  test('never resends a warning after stopping between deleting and warning', async t => {
    const world = await flagged(t);
    const { fake, sam, helper, staff } = world;
    // As if Herald stopped right after the confirmation.
    world.store.markDeleted(1, helper.id, fake.now());
    await world.restart();
    await world.bot.tick();
    assert.equal(world.store.alert(1)!.warning, 'unconfirmed');
    assert.equal(sam.dms.length, 0);
    assert.match(about(alertsIn(fake, staff)[0]), /may not have arrived/i);
  });
});

describe('who can use it', () => {
  test('after a claim, only the claimer or an admin', async t => {
    const { fake, bot, store, sam, helper, staffRole, post } = await flagged(t);
    const other = fake.member('Other', { roles: [staffRole] });
    const admin = fake.member('Admin');
    store.set('admins', [admin.id]);
    const early = await fake.click(other, post, DELETE);
    await fake.click(helper, post, "I'll take care of it");
    await settled(fake, bot);
    const refused = await fake.click(other, post, DELETE);
    assert.match(refused.followUps[0].content, new RegExp(`<@${helper.id}> is already taking care`));
    const late = await fake.click(other, early.followUps[0], YES);
    assert.match(late.text, new RegExp(`<@${helper.id}> is already taking care`));
    assert.equal(sam.dms.length, 0);
    await fake.click(admin, (await fake.click(admin, post, DELETE)).followUps[0], YES);
    assert.equal(sam.dms.length, 1);
  });

  test('someone who lost their role after asking', async t => {
    const { fake, sam, helper, post, left } = await flagged(t);
    const ask = await fake.click(helper, post, DELETE);
    helper.roles = [];
    const reply = await fake.click(helper, ask.followUps[0], YES);
    assert.match(reply.followUps[0].content, /only staff/i);
    assert.deepEqual([left().length, sam.dms.length], [3, 0]);
  });
});

test('includes a copy posted while the question was open', async t => {
  const world = await flagged(t);
  const { fake, bot, sam, helper, rides, post } = world;
  const ask = await fake.click(helper, post, DELETE);
  fake.post(sam, rides, TEXT);
  await settled(fake, bot);
  await fake.click(helper, ask.followUps[0], YES);
  assert.equal(fake.messagesIn(rides).length, 0);
  assert.match(about(post), /deleted 4 copies/);
});

test('the same scam posted again after deletion makes a new alert', async t => {
  const world = await flagged(t);
  const { fake, helper, post, sam, rides, staff } = world;
  await fake.click(helper, (await fake.click(helper, post, DELETE)).followUps[0], YES);
  await flag(world, sam, rides, TEXT);
  assert.equal(alertsIn(fake, staff).length, 2);
  assert.ok(labels(alertsIn(fake, staff)[1]).includes(DELETE));
});
