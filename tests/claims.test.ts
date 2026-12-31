import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { labels } from './fake-discord.js';
import { alertsIn, flag, settled, watchedServer } from './harness.js';

const HIGH = 'free nitro https://dlscord-gift.com/x';
const MINE = "I'll take care of it";
const BACK = 'Hand it back';
const DELETE = 'Delete and warn';
const button = (post: any, label: string) => post.components.flatMap((row: any) => row.components).find((b: any) => b.label === label).custom_id;

test('claiming shows who has it and offers to hand it back', async t => {
  const world = await watchedServer(t);
  const { fake, store, sam, helper, rides, bot } = world;
  const { post, messageId } = await flag(world, sam, rides, HIGH);
  assert.deepEqual(labels(post), [DELETE, MINE, 'Open message']);
  await fake.click(helper, post, MINE);
  await settled(fake, bot);
  assert.equal(store.alert(1)!.claimedBy, helper.id);
  assert.match(JSON.stringify(post.embeds), new RegExp(`<@${helper.id}> is taking care of this`));
  assert.deepEqual(labels(post), [DELETE, BACK, 'Open message']);
  assert.ok(fake.messagesIn(rides).some(m => m.id === messageId), 'the message must stay');
});

test('handing it back lets someone else claim it', async t => {
  const world = await watchedServer(t);
  const { fake, store, sam, helper, rides, mediaRole, bot } = world;
  const { post } = await flag(world, sam, rides, HIGH);
  await fake.click(helper, post, MINE);
  await fake.click(helper, post, BACK);
  await settled(fake, bot);
  assert.equal(store.alert(1)!.status, 'open');
  assert.doesNotMatch(JSON.stringify(post.embeds), /taking care/);
  assert.deepEqual(labels(post), [DELETE, MINE, 'Open message']);
  const media = fake.member('Media', { roles: [mediaRole] });
  await fake.click(media, post, MINE);
  assert.equal(store.alert(1)!.claimedBy, media.id);
});

test('when two people click together, one wins and the other is told who', async t => {
  const world = await watchedServer(t);
  const { fake, store, sam, helper, rides, staffRole } = world;
  const other = fake.member('Other', { roles: [staffRole] });
  const { post } = await flag(world, sam, rides, HIGH);
  const id = button(post, MINE);
  const [first, second] = await Promise.all([fake.clickId(helper, post, id), fake.clickId(other, post, id)]);
  const winner = store.alert(1)!.claimedBy;
  const loser = winner === helper.id ? second : first;
  assert.ok([helper.id, other.id].includes(winner!));
  assert.match(loser.followUps[0].content, new RegExp(`<@${winner}> is already taking care`));
  assert.ok(loser.followUps[0].flags & 64);
});

describe('who may use the buttons', () => {
  test('not ordinary members', async t => {
    const world = await watchedServer(t);
    const { fake, store, sam, rides } = world;
    const { post } = await flag(world, sam, rides, HIGH);
    const reply = await fake.click(fake.member('Visitor'), post, MINE);
    assert.equal(store.alert(1)!.status, 'open');
    assert.match(reply.followUps[0].content, /staff, media or the admin list/i);
    assert.ok(reply.followUps[0].flags & 64);
  });

  test('someone on the admin list with no staff role, but not once removed from it', async t => {
    const world = await watchedServer(t);
    const { fake, store, sam, rides } = world;
    const admin = fake.member('Admin');
    store.set('admins', [admin.id]);
    const { post } = await flag(world, sam, rides, HIGH);
    await fake.click(admin, post, MINE);
    assert.equal(store.alert(1)!.claimedBy, admin.id);
    store.set('admins', []);
    const reply = await fake.click(admin, post, BACK);
    assert.equal(store.alert(1)!.claimedBy, admin.id);
    assert.match(reply.followUps[0].content, /admin list/i);
  });

  test('only the claimer or an admin can hand back', async t => {
    const world = await watchedServer(t);
    const { fake, store, sam, helper, rides, staffRole } = world;
    const other = fake.member('Other', { roles: [staffRole] });
    const { post } = await flag(world, sam, rides, HIGH);
    await fake.click(helper, post, MINE);
    const reply = await fake.click(other, post, BACK);
    assert.equal(store.alert(1)!.claimedBy, helper.id);
    assert.match(reply.followUps[0].content, new RegExp(`<@${helper.id}>`));
    assert.deepEqual(labels(reply.followUps[0]), []);
  });
});

describe("an admin and someone else's claim", () => {
  async function claimed(t: Parameters<typeof watchedServer>[0]) {
    const world = await watchedServer(t);
    const admin = world.fake.member('Admin');
    world.store.set('admins', [admin.id]);
    const { post } = await flag(world, world.sam, world.rides, HIGH);
    await world.fake.click(world.helper, post, MINE);
    const choice = await world.fake.click(admin, post, BACK);
    return { ...world, admin, post, choice, menu: { ...choice.followUps[0] } };
  }

  test('asks whether to take it over or hand it back', async t => {
    const { store, helper, menu } = await claimed(t);
    assert.equal(store.alert(1)!.claimedBy, helper.id);
    assert.deepEqual(labels(menu), ['Take it over', BACK]);
    assert.ok(menu.flags & 64);
  });
  test('takes it over', async t => {
    const { fake, bot, store, admin, menu, post } = await claimed(t);
    const reply = await fake.click(admin, menu, 'Take it over');
    await settled(fake, bot);
    assert.equal(store.alert(1)!.claimedBy, admin.id);
    assert.match(JSON.stringify(post.embeds), new RegExp(`<@${admin.id}> is taking care`));
    assert.deepEqual(labels(reply.message), []);
  });
  test('hands it back for them', async t => {
    const { fake, bot, store, admin, menu, post } = await claimed(t);
    await fake.click(admin, menu, BACK);
    await settled(fake, bot);
    assert.equal(store.alert(1)!.status, 'open');
    assert.ok(labels(post).includes(MINE));
  });
  test('does nothing if the claim changed in the meantime', async t => {
    const { fake, store, admin, helper, menu, staffRole } = await claimed(t);
    const other = fake.member('Other', { roles: [staffRole] });
    store.handBack(1, helper.id);
    store.claim(1, other.id);
    const reply = await fake.click(admin, menu, 'Take it over');
    assert.equal(store.alert(1)!.claimedBy, other.id);
    assert.match(reply.text, /changed/i);
  });
});

test('buttons still work after a restart', async t => {
  const world = await watchedServer(t);
  const { fake, sam, helper, rides } = world;
  const { post } = await flag(world, sam, rides, HIGH);
  await world.restart();
  await fake.click(helper, post, MINE);
  assert.equal(world.store.alert(1)!.claimedBy, helper.id);
});

test('explains when the alert was already deleted or has expired', async t => {
  const world = await watchedServer(t);
  const { fake, store, sam, helper, rides } = world;
  const { post } = await flag(world, sam, rides, HIGH);
  const id = button(post, MINE);
  store.markDeleted(1, helper.id, fake.now());
  assert.match((await fake.clickId(helper, post, id)).followUps[0].content, /already deleted/i);
  store.db.exec('DELETE FROM alerts');
  assert.match((await fake.clickId(helper, post, id)).followUps[0].content, /expired/i);
});

test('the same message more than 10 minutes later makes a new alert, even after a claim', async t => {
  const world = await watchedServer(t);
  const { fake, store, sam, helper, rides, staff } = world;
  const start = fake.now();
  const { post } = await flag(world, sam, rides, HIGH);
  await fake.click(helper, post, MINE);
  fake.now = () => start + 11 * 60_000;
  await flag(world, sam, rides, HIGH);
  assert.equal(alertsIn(fake, staff).length, 2);
  assert.equal(store.alert(2)!.status, 'open');
});
