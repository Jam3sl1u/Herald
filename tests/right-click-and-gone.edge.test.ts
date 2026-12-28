import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { GUILD_ID, labels, until } from './fake-discord.js';
import { alertsIn, flag, settled, watchedServer } from './harness.js';
import { Random } from './random.js';

const ACTION = 'Delete and warn';
const YES = 'Yes, delete and warn';
const HIGH = 'free nitro https://dlscord-gift.com/x';
const RUDE = 'You are all fools';
const about = (post: any) => JSON.stringify(post.embeds);

describe('right-click on unusual messages', () => {
  test('works for images, empty text, very long text and every script', async t => {
    const { fake, bot, sam, helper, unwatched, staff } = await watchedServer(t);
    const ids = [
      fake.post(sam, unwatched, '', { images: ['photo.png'] }), fake.post(sam, unwatched, ''), fake.post(sam, unwatched, '`'.repeat(4000)), fake.post(sam, unwatched, 'مرحبا 你好 🎉'), fake.post(sam, unwatched, '', { forward: 'a forwarded insult' }),
    ];
    for (const id of ids) {
      await fake.click(helper, await fake.menuAction(helper, id, ACTION), YES);
      await settled(fake, bot);
    }
    assert.equal(fake.messagesIn(unwatched).length, 0);
    assert.equal(alertsIn(fake, staff).length, ids.length);
    assert.equal(sam.dms.length, ids.length);
  });

  test('works in a thread, and for someone who already left', async t => {
    const { fake, bot, store, sam, helper, rides } = await watchedServer(t);
    const id = fake.post(sam, fake.thread(rides, 'plans'), RUDE);
    sam.left = true;
    await fake.click(helper, await fake.menuAction(helper, id, ACTION), YES);
    await settled(fake, bot);
    assert.equal(store.alert(1)!.status, 'deleted');
    assert.equal(store.alert(1)!.warning, 'failed');
  });

  test('works on messages from years ago', async t => {
    const { fake, bot, sam, helper, unwatched } = await watchedServer(t);
    const id = fake.post(sam, unwatched, RUDE, { at: Date.now() - 900 * 86_400_000, silent: true });
    await fake.click(helper, await fake.menuAction(helper, id, ACTION), YES);
    await settled(fake, bot);
    assert.equal(sam.dms.length, 1);
  });

  test('ten people picking the same message at once warn its author once', async t => {
    const { fake, bot, store, sam, unwatched, staffRole } = await watchedServer(t);
    const people = Array.from({ length: 10 }, (_, i) => fake.member(`Staff${i}`, { roles: [staffRole] }));
    const id = fake.post(sam, unwatched, RUDE);
    const asks = await Promise.all(people.map(person => fake.menuAction(person, id, ACTION)));
    const answers = await Promise.all(people.map((person, i) => fake.click(person, asks[i], YES)));
    await settled(fake, bot);
    assert.equal(sam.dms.length, 1);
    for (const answer of answers) assert.match(answer.text, /^Done|already/, 'everyone must get an answer');
    assert.equal(store.alert(2), null);
  });

  test('still works while Discord limits every step', async t => {
    const { fake, bot, sam, helper, unwatched } = await watchedServer(t);
    const id = fake.post(sam, unwatched, RUDE);
    const limits = [fake.limit('GET', /messages\/\d+/, 0, 0.2), fake.limit('DELETE', /messages/, 0, 0.2), fake.limit('POST', /callback/, 0, 0.2, { times: 2 })];
    await fake.click(helper, await fake.menuAction(helper, id, ACTION), YES);
    await settled(fake, bot);
    assert.deepEqual(limits.map(limit => limit.denied), [1, 1, 2]);
    assert.equal(sam.dms.length, 1);
  });

  test('forged addresses in the button do nothing', async t => {
    const world = await watchedServer(t, { expectErrors: true });
    const { fake, store, sam, helper, rides } = world;
    const { post } = await flag(world, sam, rides, HIGH);
    for (const id of ['alert:confirm-message:1:2', `alert:confirm-message:${rides}:999`, 'alert:confirm-message::', 'alert:confirm-message:x:y']) await fake.clickId(helper, post, id);
    assert.equal(fake.messagesIn(rides).length, 1);
    assert.equal(sam.dms.length, 0);
    assert.equal(store.alert(2), null);
  });
});

describe('messages that disappear by themselves', () => {
  test('a moderator bulk-deleting 100 copies is noted with a few edits, not 100', async t => {
    const { fake, bot, store, sam, rides, staff } = await watchedServer(t);
    const ids = Array.from({ length: 100 }, () => fake.post(sam, rides, HIGH));
    await settled(fake, bot);
    const before = fake.sent('PATCH', /messages/).length;
    fake.remove(...ids);
    await settled(fake, bot);
    assert.ok(fake.sent('PATCH', /messages/).length - before <= 3);
    const [post] = alertsIn(fake, staff);
    assert.match(about(post), /already gone/);
    assert.ok(labels(post).includes('Send warning'));
    assert.equal(store.copies(1).filter(copy => !copy.removedAt).length, 0);
  });

  test('a message deleted the moment it was posted still reaches staff', async t => {
    const { fake, bot, sam, rides, staff } = await watchedServer(t);
    for (let i = 0; i < 10; i++) fake.remove(fake.post(sam, rides, `${HIGH}${i}`));
    await settled(fake, bot);
    assert.equal(alertsIn(fake, staff).length, 10);
    for (const post of alertsIn(fake, staff)) assert.match(about(post), /already gone/);
  });

  test('any order of posts, deletions and clicks keeps the count of copies right', async t => {
    for (const seed of [1, 2, 3, 4]) {
      const random = new Random(seed);
      const { fake, bot, store, sam, helper, rides, drivers, staff } = await watchedServer(t);
      const alive = new Set<string>(), all = new Set<string>();
      const post = () => { const id = fake.post(sam, random.pick([rides, drivers]), HIGH); alive.add(id); all.add(id); };
      post();
      for (let i = 0; i < 25; i++) {
        if (random.chance(0.5) || !alive.size) post();
        else { const id = random.pick([...alive]); alive.delete(id); fake.remove(id); }
        if (random.chance(0.2)) { await settled(fake, bot); await fake.click(helper, alertsIn(fake, staff)[0], random.pick(labels(alertsIn(fake, staff)[0]).filter(label => /care|Hand/.test(label)))); }
      }
      await settled(fake, bot);
      const copies = store.copies(1);
      assert.equal(copies.length, all.size, `[seed ${seed}]`);
      assert.deepEqual(new Set(copies.filter(copy => !copy.removedAt).map(copy => copy.messageId)), alive, `[seed ${seed}]`);
      assert.ok(labels(alertsIn(fake, staff)[0]).includes(alive.size ? 'Delete and warn' : 'Send warning'));
    }
  });

  test('a deleted thread with flagged messages counts them as gone', async t => {
    const { fake, bot, store, sam, rides } = await watchedServer(t);
    const thread = fake.thread(rides, 'plans');
    await until(() => bot.client.channels.cache.has(thread), 'the thread');
    fake.post(sam, thread, HIGH);
    await settled(fake, bot);
    fake.dispatch('THREAD_DELETE', { id: thread, guild_id: GUILD_ID, parent_id: rides, type: 11 });
    await settled(fake, bot);
    assert.ok(store.copies(1)[0].removedAt);
  });
});
