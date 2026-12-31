import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { labels } from './fake-discord.js';
import { alertsIn, flag, settled, watchedServer } from './harness.js';
import { Random } from './random.js';

const HIGH = 'free nitro https://dlscord-gift.com/x';
const MINE = "I'll take care of it";
const BACK = 'Hand it back';
const claimButton = (post: any) => labels(post).find(label => label === MINE || label === BACK);

describe('many people at once', () => {
  test('of 20 clicks together, one wins and 19 are told who has it', async t => {
    const world = await watchedServer(t);
    const { fake, store, sam, rides, staffRole } = world;
    const staff = Array.from({ length: 20 }, (_, i) => fake.member(`Staff${i}`, { roles: [staffRole] }));
    const { post } = await flag(world, sam, rides, HIGH);
    const replies = await Promise.all(staff.map(person => fake.clickId(person, post, 'alert:claim:1:')));
    const winner = store.alert(1)!.claimedBy;
    assert.equal(replies.filter(reply => !reply.followUps.length).length, 1);
    for (const reply of replies.filter(reply => reply.followUps.length)) assert.match(reply.followUps[0].content, new RegExp(`<@${winner}> is already taking care`));
  });

  test('one person clicking five times has it once', async t => {
    const world = await watchedServer(t);
    const { fake, store, sam, helper, rides, bot } = world;
    const { post } = await flag(world, sam, rides, HIGH);
    await Promise.all(Array.from({ length: 5 }, () => fake.clickId(helper, post, 'alert:claim:1:')));
    await settled(fake, bot);
    assert.equal(store.alert(1)!.claimedBy, helper.id);
    assert.equal(claimButton(post), BACK);
  });

  test('ten alerts claimed by ten people at once do not get mixed up', async t => {
    const world = await watchedServer(t);
    const { fake, store, rides, staffRole, staff, bot } = world;
    const people = Array.from({ length: 10 }, (_, i) => fake.member(`Staff${i}`, { roles: [staffRole] }));
    for (let i = 0; i < 10; i++) fake.post(fake.member(`Scammer${i}`), rides, HIGH);
    await settled(fake, bot);
    await Promise.all(alertsIn(fake, staff).map((post, i) => fake.click(people[i], post, MINE)));
    await settled(fake, bot);
    for (const [i, post] of alertsIn(fake, staff).entries()) assert.ok(post.embeds[0].description.includes(`<@${people[i].id}> is taking care`));
    assert.equal(store.unsynced().length, 0);
  });
});

describe('any order of clicks, on old and new buttons', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) test(`keeps the alert and its post correct (seed ${seed})`, async t => {
    const random = new Random(seed);
    const world = await watchedServer(t);
    const { fake, store, sam, rides, drivers, staffRole, bot } = world;
    const [ann, ben, admin, visitor] = [fake.member('Ann', { roles: [staffRole] }), fake.member('Ben', { roles: [staffRole] }), fake.member('Admin'), fake.member('Visitor')];
    store.set('admins', [admin.id]);
    const { post } = await flag(world, sam, rides, HIGH);
    let owner: string | null = null;
    for (let i = 0; i < 30; i++) {
      const person = random.pick([ann, ben, admin, visitor]), about = random.pick([ann, ben, admin]).id;
      const action = random.pick(['claim', 'back', 'take-over', 'release']);
      await fake.clickId(person, post, `alert:${action}:1:${about}`);
      if (person !== visitor) {
        if (action === 'claim') owner ??= person.id;
        if (action === 'back' && owner === person.id) owner = null;
        if (action === 'take-over' && person === admin && owner === about) owner = admin.id;
        if (action === 'release' && person === admin && owner === about) owner = null;
      }
      if (random.chance(0.15)) fake.post(sam, drivers, HIGH);
      assert.equal(store.alert(1)!.claimedBy, owner, `after ${action} by ${person.name}`);
      await settled(fake, bot);
      assert.equal(claimButton(post), owner ? BACK : MINE);
      assert.equal(post.embeds[0].description.includes('is taking care'), owner !== null);
    }
  });
});

test('buttons with broken or unknown details never change an alert', async t => {
  const world = await watchedServer(t);
  const { fake, store, sam, helper, rides } = world;
  const { post } = await flag(world, sam, rides, HIGH);
  const before = JSON.stringify(store.alert(1));
  for (const id of ['alert:claim:999:', 'alert:claim::', 'alert:claim:-1:', 'alert:claim:abc:', 'alert:claim:1.5:', 'alert:claim:1; DROP TABLE alerts:', 'alert:take-over:1:', `alert:release:1:${helper.id}`, 'alert:back:1:']) {
    const reply = await fake.clickId(helper, post, id);
    assert.ok(reply.followUps.length, `${id} was met with silence`);
    assert.equal(JSON.stringify(store.alert(1)), before, id);
  }
});

describe('when Discord is slow or failing', () => {
  test('a click still counts when the answer and the edit are both limited', async t => {
    const world = await watchedServer(t);
    const { fake, store, sam, helper, rides, staff, bot } = world;
    const { post } = await flag(world, sam, rides, HIGH);
    const limits = [fake.limit('POST', /callback$/, 0, 0.3), fake.limit('PATCH', new RegExp(`/channels/${staff}/messages`), 0, 0.3)];
    await fake.click(helper, post, MINE);
    await settled(fake, bot);
    assert.deepEqual(limits.map(limit => limit.denied), [1, 1]);
    assert.equal(store.alert(1)!.claimedBy, helper.id);
    assert.equal(claimButton(post), BACK);
  });

  test('a claim is kept when the post cannot be updated, and shown a minute later', async t => {
    const world = await watchedServer(t, { expectErrors: true });
    const { fake, store, sam, helper, rides, bot } = world;
    const { post } = await flag(world, sam, rides, HIGH);
    fake.fail('PATCH', /messages/, 500, 0, 1);
    await fake.click(helper, post, MINE);
    assert.equal(store.alert(1)!.claimedBy, helper.id);
    assert.equal(claimButton(post), MINE);
    await bot.tick();
    assert.equal(claimButton(post), BACK);
  });

  test('a claim during a flood of copies shows up quickly', async t => {
    const world = await watchedServer(t);
    const { fake, sam, helper, rides, staff, bot } = world;
    const { post } = await flag(world, sam, rides, HIGH);
    fake.limit('PATCH', new RegExp(`/channels/${staff}/messages`), 5, 0.5);
    for (let i = 0; i < 40; i++) fake.post(sam, rides, HIGH);
    const started = Date.now();
    await fake.click(helper, post, MINE);
    await settled(fake, bot);
    assert.ok(Date.now() - started < 1500, `${Date.now() - started} ms`);
    assert.match(post.embeds[0].description, /is taking care/);
  });
});

test('losing a staff role takes effect on the next click', async t => {
  const world = await watchedServer(t);
  const { fake, store, sam, helper, rides } = world;
  const { post } = await flag(world, sam, rides, HIGH);
  helper.roles = [];
  await fake.click(helper, post, MINE);
  assert.equal(store.alert(1)!.status, 'open');
});

for (const choice of ['Take it over', BACK]) {
  test(`"${choice}" still updates the alert when Herald can't answer the admin`, async t => {
    const world = await watchedServer(t, { expectErrors: true });
    const { fake, store, bot, sam, helper, rides } = world;
    const admin = fake.member('Admin');
    store.set('admins', [admin.id]);
    const { post } = await flag(world, sam, rides, HIGH);
    await fake.click(helper, post, MINE);
    await settled(fake, bot);
    const ask = await fake.click(admin, post, BACK);
    fake.fail('PATCH', /webhooks/, 500, 0, 1);
    await fake.click(admin, ask.followUps[0], choice).catch(() => undefined);
    await settled(fake, bot);
    assert.equal(store.alert(1)!.claimedBy, choice === BACK ? null : admin.id);
    assert.equal(JSON.stringify(post.embeds).includes(helper.id), false);
  });
}
