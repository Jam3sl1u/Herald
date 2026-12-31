import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { until } from './fake-discord.js';
import { alertsIn, settled, watchedServer } from './harness.js';
import { Random } from './random.js';

const HIGH = 'free nitro https://dlscord-gift.com/x';
const MEDIUM = 'Earn $500/week from home, WhatsApp me';
const CLEAN = 'who needs a ride tonight?';
const minutes = (count: number) => count * 60_000;
const posted = (alert: any) => Number(alert.embeds[0].fields?.[0]?.name.match(/Posted (\d+) times/)?.[1] ?? 1);

describe('a flood', () => {
  test('of 100 copies makes one alert, is shown in full within seconds, and spares Discord', async t => {
    const { fake, bot, sam, rides, drivers, staff } = await watchedServer(t);
    // Discord allows about 5 edits in 5 seconds. This is 10 times faster, so the test is too.
    const limit = fake.limit('PATCH', new RegExp(`/channels/${staff}/messages`), 5, 0.5);
    const started = Date.now();
    for (let i = 0; i < 100; i++) fake.post(sam, i % 2 ? rides : drivers, HIGH);
    await settled(fake, bot);
    const [alert, ...rest] = alertsIn(fake, staff);
    assert.equal(rest.length, 0);
    assert.equal(posted(alert), 100);
    assert.ok(limit.used <= 10 && Date.now() - started < 2000, `${fake.sent('PATCH', /messages/).length} edits in ${Date.now() - started} ms`);
  });

  test('from 20 people at once keeps everyone apart', async t => {
    const { fake, bot, rides, drivers, staff } = await watchedServer(t);
    const people = Array.from({ length: 20 }, (_, i) => fake.member(`Raider${i}`));
    for (let round = 0; round < 5; round++) for (const person of people) fake.post(person, round % 2 ? rides : drivers, HIGH);
    await settled(fake, bot);
    const alerts = alertsIn(fake, staff);
    assert.equal(alerts.length, 20);
    for (const alert of alerts) assert.equal(posted(alert), 5);
  });

  test('of copies pings staff only once', async t => {
    const { fake, bot, sam, rides, staff } = await watchedServer(t);
    for (let i = 0; i < 30; i++) fake.post(sam, rides, HIGH);
    await settled(fake, bot);
    assert.equal(fake.messagesIn(staff).filter(m => m.content).length, 1);
  });
});

describe('changes while a post is being written', () => {
  test('are not lost when the next write fails', async t => {
    const { fake, bot, sam, rides, drivers, staff } = await watchedServer(t, { expectErrors: true });
    fake.post(sam, rides, HIGH);
    await settled(fake, bot);
    const path = new RegExp(`/channels/${staff}/messages`);
    // The first edit has to wait. Meanwhile another copy arrives, and the edit that shows it fails.
    const limit = fake.limit('PATCH', path, 0, 0.3);
    fake.fail('PATCH', path, 500, 0, 1, { body: /Posted 3 times/ });
    fake.post(sam, drivers, HIGH);
    await until(() => limit.denied, 'the edit to be held up');
    fake.post(sam, drivers, HIGH);
    await settled(fake, bot);
    fake.recover();
    await bot.tick();
    assert.equal(posted(alertsIn(fake, staff)[0]), 3);
  });
});

describe('edits', () => {
  test('any order of posts, copies and edits ends with the right alerts', async t => {
    for (const seed of [1, 2, 3, 4]) {
      const random = new Random(seed);
      const { fake, bot, store, rides, drivers, staff } = await watchedServer(t);
      const people = [fake.member('A'), fake.member('B')];
      const messages: { id: string; scam: boolean }[] = [];
      for (let i = 0; i < 40; i++) {
        const target = random.pick(messages), text = random.pick([HIGH, MEDIUM, CLEAN, `${CLEAN} ${i}`, `${HIGH}${i}`]);
        const scam = text !== CLEAN && !text.startsWith(CLEAN);
        if (target && random.chance(0.4)) { fake.edit(target.id, text); target.scam ||= scam; }
        else messages.push({ id: fake.post(random.pick(people), random.pick([rides, drivers]), text), scam });
        if (random.chance(0.3)) await settled(fake, bot);
      }
      await settled(fake, bot);
      for (const { id, scam } of messages) if (scam) assert.ok(store.alertForMessage(id), `[seed ${seed}] a scam has no alert`);
      const ids = new Set(messages.map(m => store.alertForMessage(m.id)?.id).filter(Boolean));
      assert.equal(alertsIn(fake, staff).length, ids.size, `[seed ${seed}]`);
      assert.deepEqual(store.unsynced(), []);
    }
  });

  test('editing a flagged message 50 times keeps one alert that still fits', async t => {
    const { fake, bot, store, sam, rides, staff } = await watchedServer(t);
    const id = fake.post(sam, rides, 'https://bit.ly/abc');
    await settled(fake, bot);
    for (let i = 0; i < 50; i++) fake.edit(id, `${i % 2 ? HIGH : MEDIUM} ${'x'.repeat(1900)}${i}`);
    await settled(fake, bot);
    assert.equal(alertsIn(fake, staff).length, 1);
    assert.match(alertsIn(fake, staff)[0].embeds[0].title, /HIGH/);
    assert.ok(store.alertForMessage(id)!.content!.length < 10_000, 'the saved text must not grow with every edit');
  });

  test('an edit of a message from last week is checked too', async t => {
    const { fake, bot, sam, rides, staff } = await watchedServer(t);
    const id = fake.post(sam, rides, CLEAN, { at: Date.now() - minutes(7 * 24 * 60), silent: true });
    fake.edit(id, HIGH);
    await settled(fake, bot);
    assert.equal(alertsIn(fake, staff).length, 1);
  });

  test('two people editing at the same moment make two alerts', async t => {
    const { fake, bot, sam, rides, staff } = await watchedServer(t);
    const other = fake.member('Other');
    const ids = [fake.post(sam, rides, CLEAN), fake.post(other, rides, CLEAN)];
    for (const id of ids) fake.edit(id, HIGH);
    await settled(fake, bot);
    assert.equal(alertsIn(fake, staff).length, 2);
  });
});

describe('the time limit for copies', () => {
  for (const [gap, count] of [[minutes(10), 1], [minutes(10) + 1, 2]] as const) {
    test(`${gap} ms apart makes ${count} alert${count > 1 ? 's' : ''}`, async t => {
      const { fake, bot, sam, rides, staff } = await watchedServer(t);
      const at = Date.now() - minutes(20);
      fake.post(sam, rides, HIGH, { at });
      fake.post(sam, rides, HIGH, { at: at + gap });
      await settled(fake, bot);
      assert.equal(alertsIn(fake, staff).length, count);
    });
  }
});

test('channel names of every kind keep the links working', async t => {
  const { fake, bot, store, sam, staff } = await watchedServer(t);
  const names = ['a]b[c', '**x**', '🎉-party', 'x'.repeat(100), '(paren)', '`tick`'].map(name => fake.channel(name));
  store.watch(names);
  await until(() => names.every(id => bot.client.channels.cache.has(id)), 'the channels');
  for (const channel of names) fake.post(sam, channel, HIGH);
  await settled(fake, bot);
  const { value } = alertsIn(fake, staff)[0].embeds[0].fields[0];
  assert.equal([...value.matchAll(/\]\(https:\/\/discord\.com\/channels\/\d+\/\d+\/\d+\)/g)].length, names.length);
});

test('still pings when an alert turns high while Herald finds out that its post was deleted', async t => {
  const { fake, bot, sam, rides, drivers, staff, staffRole, mediaRole } = await watchedServer(t);
  fake.post(sam, rides, MEDIUM);
  await settled(fake, bot);
  fake.remove(alertsIn(fake, staff)[0].id);
  const limit = fake.limit('PATCH', /messages/, 0, 0.3);
  fake.post(sam, rides, MEDIUM);
  await until(() => limit.denied, 'an edit of the deleted post');
  fake.post(sam, drivers, MEDIUM);
  await settled(fake, bot);
  const [alert, ...rest] = alertsIn(fake, staff);
  assert.equal(rest.length, 0);
  assert.match(alert.embeds[0].title, /HIGH/);
  assert.equal(alert.content, `<@&${staffRole}> <@&${mediaRole}>`);
});

test('replaces a deleted post more than once, each with its own repeat protection', async t => {
  const { fake, bot, sam, rides, drivers, staff } = await watchedServer(t);
  fake.post(sam, rides, HIGH);
  await settled(fake, bot);
  const nonces = [alertsIn(fake, staff)[0].nonce];
  for (let i = 0; i < 3; i++) {
    fake.remove(alertsIn(fake, staff)[0].id);
    fake.post(sam, drivers, HIGH);
    await settled(fake, bot);
    assert.equal(alertsIn(fake, staff).length, 1);
    nonces.push(alertsIn(fake, staff)[0].nonce);
  }
  assert.equal(new Set(nonces).size, 4);
  for (const nonce of nonces) assert.ok(nonce.length <= 25, 'Discord allows 25 characters');
});

test('a long flagged message edited into something worse shows how it started and what it became', async t => {
  const { fake, bot, sam, rides, staff } = await watchedServer(t);
  const low = 'https://bit.ly/3xyz';
  for (const [first, then] of [[`${MEDIUM} ${'ok '.repeat(1200)}`, `${'so '.repeat(20)} ${HIGH} ${'so '.repeat(1100)}`], [`${low} ${'hm '.repeat(660)}`, HIGH]]) {
    const id = fake.post(sam, rides, first);
    await settled(fake, bot);
    fake.edit(id, then);
    await settled(fake, bot);
    const { description } = alertsIn(fake, staff).at(-1).embeds[0];
    assert.ok(description.includes(first.slice(0, 30)) && description.includes(HIGH), description);
    assert.ok(description.length <= 4096);
  }
});

test('a message edited long ago is not checked again when it is pinned or its link loads', async t => {
  const { fake, store, bot, sam, rides, staff } = await watchedServer(t);
  const id = fake.post(sam, rides, 'oldword one');
  fake.edit(id, 'oldword two');
  await settled(fake, bot);
  store.addTerm('harmful', 'oldword', 'high');
  const start = fake.now();
  fake.now = () => start + minutes(10) + 1000;
  fake.preview(id);
  await settled(fake, bot);
  assert.equal(alertsIn(fake, staff).length, 0);
  fake.edit(id, 'oldword three');
  await settled(fake, bot);
  assert.equal(alertsIn(fake, staff).length, 1);
});
