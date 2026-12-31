import assert from 'node:assert/strict';
import { describe, test, type TestContext } from 'node:test';
import { until } from './fake-discord.js';
import { alertsIn, settled, watchedServer } from './harness.js';
import { Random } from './random.js';

const TEXT = 'Earn $500/week from home, WhatsApp me';
const DELETE = 'Delete and warn';
const YES = 'Yes, delete and warn';
const about = (post: any) => JSON.stringify(post.embeds);

async function flagged(t: TestContext, count: number, options = {}) {
  const world = await watchedServer(t, options);
  const { fake, bot, sam, rides, drivers, staff } = world;
  const copies = Array.from({ length: count }, (_, i) => fake.post(sam, i % 2 ? drivers : rides, TEXT));
  await settled(fake, bot);
  const [post] = alertsIn(fake, staff);
  const left = () => [...fake.messagesIn(rides), ...fake.messagesIn(drivers)].filter(m => copies.includes(m.id)).length;
  const ask = async (who = world.helper) => (await fake.click(who, post, DELETE)).followUps[0];
  return Object.assign(world, { copies, post, left, ask });
}

describe('when Discord limits it', () => {
  test('deletes all 30 copies and warns once, however often it has to wait', async t => {
    const { fake, bot, store, sam, helper, post, left, ask } = await flagged(t, 30);
    const limit = fake.limit('DELETE', /messages/, 10, 0.2);
    await fake.click(helper, await ask(), YES);
    await settled(fake, bot);
    assert.equal(left(), 0);
    assert.equal(sam.dms.length, 1);
    assert.equal(fake.sent('DELETE', /messages/).length, 30, 'no copy may be deleted twice');
    assert.ok(limit.used <= 10);
    assert.match(about(post), /deleted 30 copies/);
    assert.equal(store.alert(1)!.warning, 'sent');
  });

  test('waits to send the warning, and sends it once', async t => {
    const { fake, bot, sam, helper, ask } = await flagged(t, 2);
    const limits = [fake.limit('POST', /users\/@me\/channels/, 0, 0.3), fake.limit('POST', new RegExp(`/channels/${sam.id}1/messages`), 0, 0.3, { times: 2 })];
    await fake.click(helper, await ask(), YES);
    await settled(fake, bot);
    assert.deepEqual(limits.map(limit => limit.denied), [1, 2]);
    assert.equal(sam.dms.length, 1);
  });
});

describe('when some of it fails', () => {
  test('any mix of failures deletes what it can, never warns twice, and reports the truth', async t => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const random = new Random(seed);
      const { fake, bot, store, sam, helper, post, left, ask, copies } = await flagged(t, 6, { expectErrors: true });
      const stuck = copies.filter(() => seed === 1 || random.chance(0.4)), dmFails = random.chance(0.4);
      for (const id of stuck) fake.fail('DELETE', new RegExp(id), random.pick([403, 500]), 50013);
      if (dmFails) fake.fail('POST', new RegExp(`/channels/${sam.id}1/messages`), 403, 50007);
      await fake.click(helper, await ask(), YES);
      await settled(fake, bot);
      const name = `[seed ${seed}] ${stuck.length} of 6 stuck`;
      assert.equal(left(), stuck.length, name);
      assert.equal(sam.dms.length, stuck.length === 6 || dmFails ? 0 : 1, name);
      if (stuck.length === 6) assert.equal(store.alert(1)!.status, 'open', name);
      else {
        assert.match(about(post), new RegExp(`deleted ${6 - stuck.length} cop`), name);
        assert.match(about(post), dmFails ? /couldn't be delivered/ : /was delivered/, name);
        assert.equal(/Couldn't delete/.test(about(post)), stuck.length > 0, name);
      }
    }
  });

  test('a failure right after deleting does not delete or warn again', async t => {
    const { fake, bot, sam, helper, left, ask } = await flagged(t, 1, { expectErrors: true });
    fake.fail('DELETE', /messages/, 500, 0, 1, { afterwards: true });
    const question = await ask();
    await fake.click(helper, question, YES);
    await settled(fake, bot);
    for (let i = 0; i < 3; i++) await fake.clickId(helper, question, 'alert:confirm:1:');
    await settled(fake, bot);
    assert.ok(sam.dms.length <= 1);
    assert.equal(left(), 0);
  });

  test('works for someone who left the server or closed their DMs', async t => {
    for (const change of [{ left: true }, { dmsOff: true }]) {
      const { fake, bot, sam, helper, post, left, ask } = await flagged(t, 2, { expectErrors: true });
      Object.assign(sam, change);
      await fake.click(helper, await ask(), YES);
      await settled(fake, bot);
      assert.equal(left(), 0);
      assert.match(about(post), /couldn't be delivered/);
    }
  });
});

describe('several people and messages at once', () => {
  test('ten people confirming together delete and warn once', async t => {
    const { fake, bot, sam, staffRole, copies, ask } = await flagged(t, 5);
    const people = Array.from({ length: 10 }, (_, i) => fake.member(`Staff${i}`, { roles: [staffRole] }));
    const questions = await Promise.all(people.map(ask));
    await Promise.all(people.map((person, i) => fake.click(person, questions[i], YES)));
    await settled(fake, bot);
    assert.equal(sam.dms.length, 1);
    assert.equal(fake.sent('DELETE', /messages/).length, copies.length);
  });

  test('eight alerts deleted together each warn the right person', async t => {
    const world = await watchedServer(t);
    const { fake, bot, helper, rides, staff } = world;
    const scammers = Array.from({ length: 8 }, (_, i) => fake.member(`Scammer${i}`));
    for (const person of scammers) fake.post(person, rides, TEXT);
    await settled(fake, bot);
    const questions = await Promise.all(alertsIn(fake, staff).map(post => fake.click(helper, post, DELETE)));
    await Promise.all(questions.map(question => fake.click(helper, question.followUps[0], YES)));
    await settled(fake, bot);
    assert.deepEqual(scammers.map(person => person.dms.length), scammers.map(() => 1));
    assert.equal(fake.messagesIn(rides).length, 0);
  });

  test('never touches other messages, even from the same person', async t => {
    const { fake, bot, sam, helper, rides, ask } = await flagged(t, 2);
    const innocent = [fake.post(sam, rides, 'see you at 7'), fake.post(helper, rides, TEXT.toUpperCase())];
    await settled(fake, bot);
    await fake.click(helper, await ask(), YES);
    await settled(fake, bot);
    assert.deepEqual(fake.messagesIn(rides).map(m => m.id), innocent);
  });

  test('a copy posted while deleting is not lost', async t => {
    const { fake, bot, store, sam, helper, rides, ask } = await flagged(t, 10);
    const limit = fake.limit('DELETE', /messages/, 3, 0.2);
    const done = fake.click(helper, await ask(), YES);
    await until(() => limit.used >= 3, 'the deletion to be under way');
    const late = fake.post(sam, rides, TEXT);
    await done;
    await settled(fake, bot);
    assert.ok(store.alertForMessage(late), 'the late copy must be on an alert');
    assert.ok(store.alertForMessage(late)!.status === 'open' || !fake.messagesIn(rides).some(m => m.id === late));
  });
});

test('confirming an old question after an admin took the alert over does nothing', async t => {
  const { fake, bot, store, sam, helper, post, left, ask } = await flagged(t, 2);
  const admin = fake.member('Admin');
  store.set('admins', [admin.id]);
  const question = await ask();
  await fake.click(admin, post, "I'll take care of it");
  const result = await fake.click(helper, question, YES);
  await settled(fake, bot);
  assert.deepEqual([left(), sam.dms.length], [2, 0]);
  assert.match(result.text, /already taking care/);
});

test('the warning names the channel, not the title the member gave a thread', async t => {
  const world = await watchedServer(t);
  const { fake, bot, sam, helper, rides } = world;
  const thread = fake.thread(rides, 'bad words by discord-nitro');
  const other = fake.thread(rides, 'another title');
  await fake.delivered();
  for (const id of [thread, other]) fake.post(sam, id, TEXT);
  await settled(fake, bot);
  const [post] = alertsIn(fake, world.staff);
  assert.match(JSON.stringify(post.embeds), /bad words by discord-nitro/, 'staff see the title');
  const ask = await fake.click(helper, post, DELETE);
  await fake.click(helper, ask.followUps[0], YES);
  await until(() => sam.dms.length, 'the warning');
  assert.match(sam.dms[0].content, /your message in \*\*#rides\*\* because/);
  assert.doesNotMatch(sam.dms[0].content, /title|nitro/);
});
