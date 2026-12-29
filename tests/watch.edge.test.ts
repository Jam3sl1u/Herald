import assert from 'node:assert/strict';
import { describe, test, type TestContext } from 'node:test';
import { ChannelType } from 'discord.js';
import { Bot, createClient } from '../src/bot.js';
import { Store } from '../src/store.js';
import { FakeDiscord, GUILD_ID, until } from './fake-discord.js';
import { watchedServer } from './harness.js';
import { Random } from './random.js';

const HIGH = 'free nitro https://dlscord-gift.com/x';
const MEDIUM = 'Earn $500/week from home, WhatsApp me';
type World = Awaited<ReturnType<typeof watchedServer>>;
const alerts = ({ fake, staff }: Pick<World, 'fake' | 'staff'>) => fake.messagesIn(staff).filter(m => m.embeds.length);
const waitForAlerts = async (world: Pick<World, 'fake' | 'staff'>, count: number, ms = 5000) => {
  await until(() => alerts(world).length >= count, `${count} alerts`, ms);
  return alerts(world);
};

describe('many messages at once', () => {
  test('60 scams from 60 people make 60 alerts, one each', async t => {
    const world = await watchedServer(t);
    const people = Array.from({ length: 60 }, (_, i) => world.fake.member(`Raider${i}`, { days: 0 }));
    people.forEach((person, i) => world.fake.post(person, i % 2 ? world.rides : world.drivers, HIGH));
    const posted = await waitForAlerts(world, 60);
    assert.equal(posted.length, 60);
    for (const person of people) assert.equal(posted.filter(a => a.embeds[0].description.includes(`<@${person.id}>`)).length, 1);
  });

  test('a scam in the middle of 500 ordinary messages is still found quickly', async t => {
    const world = await watchedServer(t);
    const started = performance.now();
    for (let i = 0; i < 500; i++) world.fake.post(world.sam, world.rides, i === 250 ? HIGH : `see you at gate ${i}`);
    assert.equal((await waitForAlerts(world, 1)).length, 1);
    assert.ok(performance.now() - started < 3000);
  });
});

describe('when Discord limits or fails requests', () => {
  test('waits as long as it is told, then posts once', async t => {
    const world = await watchedServer(t);
    const limit = world.fake.limit('POST', new RegExp(`/channels/${world.staff}/messages`), 0, 0.5, { times: 3 });
    const started = Date.now();
    world.fake.post(world.sam, world.rides, HIGH);
    assert.equal((await waitForAlerts(world, 1)).length, 1);
    assert.ok(limit.denied >= 1 && Date.now() - started >= 450, 'did not wait');
  });

  test('copes with a limit on everything it does', async t => {
    const world = await watchedServer(t);
    world.fake.limit('POST', /./, 0, 0.3, { times: 1, global: true });
    for (let i = 0; i < 5; i++) world.fake.post(world.sam, world.rides, `${HIGH}${i}`);
    assert.equal((await waitForAlerts(world, 5)).length, 5);
  });

  for (const status of [500, 502, 503]) test(`tries again after ${status}, and posts once`, async t => {
    const world = await watchedServer(t, { expectErrors: true });
    world.fake.fail('POST', new RegExp(`/channels/${world.staff}/messages`), status, 0, 3);
    world.fake.post(world.sam, world.rides, HIGH);
    await until(() => world.errors.length, 'the failure');
    for (let i = 0; i < 5; i++) await world.bot.tick();
    assert.equal(alerts(world).length, 1);
  });

  test('a deleted staff channel does not stop Herald, and a new one gets every waiting alert', async t => {
    const world = await watchedServer(t, { expectErrors: true });
    world.fake.deleteChannel(world.staff);
    for (let i = 0; i < 3; i++) world.fake.post(world.sam, world.rides, `${HIGH}${i}`);
    await until(() => world.errors.length >= 3, 'the failures');
    const fresh = world.fake.channel('new-staff');
    world.store.set('staffChannelId', fresh);
    await until(() => world.bot.client.channels.cache.has(fresh), 'the new channel');
    await world.bot.tick();
    assert.equal(alerts({ fake: world.fake, staff: fresh }).length, 3);
  });
});

describe('unusual messages', () => {
  test('any text can be shown to staff without Discord refusing the alert', async t => {
    const world = await watchedServer(t);
    const random = new Random(7);
    const odd = ['```', '`'.repeat(3900), '**__~~||', '@everyone @here', '\u202e reversed', '\u0000', '😀'.repeat(1900), 'ﷺ'.repeat(3900), '[a](https://b.example)', '# big\n>>> quote', '\n'.repeat(3000), ...Array.from({ length: 25 }, () => random.text(300).toWellFormed())];
    // From different people, because one person's copies share an alert.
    for (const text of odd) world.fake.post(world.fake.member('Someone'), world.rides, `${HIGH} ${text}`.slice(0, 4000).toWellFormed());
    const posted = await waitForAlerts(world, odd.length);
    assert.equal(posted.length, odd.length);
    for (const alert of posted) {
      const box = alert.embeds[0].description.split('```');
      assert.equal(box.length, 3, 'the message must stay inside one box');
      assert.deepEqual(alert.allowed_mentions?.parse ?? [], []);
    }
  });

  test('names cannot break the alert', async t => {
    const world = await watchedServer(t);
    for (const name of ['**bold**', '[x](https://evil.example)', '`tick`', '@everyone', '_'.repeat(32), '||hidden||']) world.fake.post(world.fake.member(name), world.rides, HIGH);
    for (const alert of await waitForAlerts(world, 6)) assert.doesNotMatch(alert.embeds[0].description.split('\n')[0], /(?<!\\)\[x\]\(|(?<!\\)\*\*bold|(?<!\\)\|\|hidden/);
  });

  test('someone who left before the check, or whose details are missing, is still reported', async t => {
    const world = await watchedServer(t);
    world.sam.left = true;
    world.fake.post(world.sam, world.rides, HIGH);
    const [alert] = await waitForAlerts(world, 1);
    assert.match(alert.embeds[0].description, /time in the server unknown/);
  });

  test('ten images with long names from a new member fit in the alert', async t => {
    const world = await watchedServer(t);
    world.fake.post(world.fake.member('New', { days: 1 }), world.rides, HIGH, { images: Array.from({ length: 10 }, (_, i) => `${'n'.repeat(240)}${i}.png`) });
    assert.equal((await waitForAlerts(world, 1)).length, 1);
  });

  test('changing the pinged roles applies to the next alert at once', async t => {
    const world = await watchedServer(t);
    world.fake.post(world.sam, world.rides, MEDIUM);
    await waitForAlerts(world, 1);
    world.store.set('mediaRoles', [world.staffRole]);
    world.fake.post(world.sam, world.rides, `${MEDIUM} now`);
    assert.deepEqual((await waitForAlerts(world, 2)).map(a => a.content), [`<@&${world.mediaRole}>`, `<@&${world.staffRole}>`]);
  });

  test('50 roles to ping still fit in one message', async t => {
    const world = await watchedServer(t);
    world.store.set('staffRoles', Array.from({ length: 25 }, () => world.fake.role('s')));
    world.store.set('mediaRoles', Array.from({ length: 25 }, () => world.fake.role('m')));
    world.fake.post(world.sam, world.rides, HIGH);
    assert.equal((await waitForAlerts(world, 1))[0].content.split(' ').length, 50);
  });
});

describe('forum posts', () => {
  const forum = async (t: TestContext) => {
    const world = await watchedServer(t);
    const id = world.fake.channel('marketplace', { type: ChannelType.GuildForum });
    world.store.watch([id]);
    return { ...world, forum: id };
  };
  test('a risky title counts, and staff can see it', async t => {
    const world = await forum(t);
    world.fake.forumPost(world.sam, world.forum, 'Free MacBook, DM me your number', 'hurry');
    const [alert] = await waitForAlerts(world, 1);
    assert.match(alert.embeds[0].description, /Free MacBook, DM me your number\nhurry/);
  });
  test('replies do not repeat the title', async t => {
    const world = await forum(t);
    const id = world.fake.forumPost(world.sam, world.forum, 'Free MacBook, DM me your number', '');
    await waitForAlerts(world, 1);
    world.fake.post(world.helper, id, 'is this real?');
    world.fake.post(world.helper, id, HIGH);
    assert.equal((await waitForAlerts(world, 2)).length, 2);
    assert.doesNotMatch((await waitForAlerts(world, 2))[1].embeds[0].description, /MacBook/);
  });
  test('the name of an ordinary thread does not count', async t => {
    const world = await watchedServer(t);
    const id = world.fake.thread(world.rides, 'Free MacBook, DM me your number');
    world.fake.post(world.sam, id, 'see you there');
    world.fake.post(world.sam, id, HIGH);
    assert.equal((await waitForAlerts(world, 1)).length, 1);
  });
});

test('stopping while Herald is still starting never runs the once-a-minute work', async t => {
  t.mock.method(console, 'log', () => undefined);
  t.mock.timers.enable({ apis: ['setInterval'] });
  const errors = t.mock.method(console, 'error', () => undefined);
  const fake = await FakeDiscord.start();
  t.after(() => fake.stop());
  fake.limit('PUT', /commands/, 0, 0.3);
  const bot = new Bot({ token: 'token', guildId: GUILD_ID, dbPath: ':memory:', telegram: null }, createClient(fake.options), new Store(':memory:'));
  const starting = bot.start().catch(() => undefined);
  await until(() => fake.requests.length && fake.identifies.length, 'sign-in');
  await new Promise(resolve => setTimeout(resolve, 100));
  await Promise.all([bot.stop(), starting]);
  t.mock.timers.tick(120_000);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(errors.mock.calls.map(call => String(call.arguments[0])).filter(line => !line.includes('ExperimentalWarning')), []);
});
