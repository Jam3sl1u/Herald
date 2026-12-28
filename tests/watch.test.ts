import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ChannelType, Events } from 'discord.js';
import { GUILD_ID, until, type FakeDiscord } from './fake-discord.js';
import { watchedServer } from './harness.js';

const MEDIUM = 'Earn $500/week from home, WhatsApp me';
const HIGH = 'free nitro https://dlscord-gift.com/x';
const LOW = 'https://bit.ly/3xyz';
const alerts = (fake: FakeDiscord, staff: string) => fake.messagesIn(staff).filter(m => m.embeds.length);
const waitForAlerts = async (fake: FakeDiscord, staff: string, count: number) => {
  await until(() => alerts(fake, staff).length >= count, `${count} alerts`);
  return alerts(fake, staff);
};
const everything = (message: any) => JSON.stringify(message);

describe('what gets checked', () => {
  test('a risky post becomes an alert with everything staff need', async t => {
    const { fake, store, sam, rides, staff } = await watchedServer(t);
    const id = fake.post(sam, rides, MEDIUM);
    const [alert] = await waitForAlerts(fake, staff, 1);
    const [embed] = alert.embeds;
    assert.match(embed.title, /MEDIUM \(55\)/);
    assert.match(embed.description, new RegExp(`<@${sam.id}>`));
    assert.match(embed.description, /in the server 2 mo/);
    assert.match(embed.description, /0 earlier alerts/);
    assert.ok(embed.description.includes(MEDIUM));
    assert.match(everything(embed), /money bait \+30/);
    assert.match(everything(embed), /moves people to text, email or another app \+25/);
    assert.ok(everything(alert.components).includes(`https://discord.com/channels/${GUILD_ID}/${rides}/${id}`));
    await until(() => store.alertForMessage(id)!.staffMessageId === alert.id, 'the post to be recorded');
  });

  test('ignores bots, webhooks, system messages, other channels and the staff channel', async t => {
    const { fake, store, sam, rides, unwatched, staff } = await watchedServer(t);
    fake.post(fake.member('Chariot', { bot: true }), rides, HIGH);
    fake.post(sam, rides, HIGH, { webhook: true });
    fake.post(sam, rides, HIGH, { type: 7 });
    fake.post(sam, unwatched, HIGH);
    fake.post(sam, fake.thread(unwatched, 'side talk'), HIGH);
    fake.post(sam, staff, HIGH);
    fake.post(sam, rides, 'Is there a ride this Sunday?');
    const last = fake.post(sam, rides, MEDIUM);
    await waitForAlerts(fake, staff, 1);
    assert.equal(alerts(fake, staff).length, 1);
    assert.equal(store.alertForMessage(last)!.id, 1);
  });

  test('never checks the staff channel, even if it was added to the watch list', async t => {
    const { fake, sam, rides, staff } = await watchedServer(t, { prepare: (_, store) => { store.watch([store.get('staffChannelId')!]); } });
    fake.post(sam, staff, HIGH);
    fake.post(sam, fake.thread(staff, 'staff talk'), HIGH);
    fake.post(sam, rides, MEDIUM);
    await waitForAlerts(fake, staff, 1);
    assert.equal(alerts(fake, staff).length, 1);
  });

  test('checks public threads and forum posts, but not private threads', async t => {
    const { fake, sam, rides, staff } = await watchedServer(t);
    fake.post(sam, fake.thread(rides, 'private', ChannelType.PrivateThread), HIGH);
    fake.post(sam, fake.thread(rides, 'public'), MEDIUM);
    const [alert] = await waitForAlerts(fake, staff, 1);
    assert.match(alert.embeds[0].title, /MEDIUM/);
  });

  test('checks forwarded messages', async t => {
    const { fake, sam, rides, staff } = await watchedServer(t);
    fake.post(sam, rides, '', { forward: HIGH });
    const [alert] = await waitForAlerts(fake, staff, 1);
    assert.match(alert.embeds[0].title, /HIGH/);
    assert.ok(alert.embeds[0].description.includes(HIGH));
  });

  test('counts pings, images, trusted roles, account age and time in the server', async t => {
    const { fake, store, rides, drivers } = await watchedServer(t);
    const trusted = fake.role('Leaders');
    store.set('trustedRoles', [trusted]);
    const crowd = Array.from({ length: 5 }, (_, i) => fake.member(`m${i}`));
    const newcomer = fake.member('Newcomer', { days: 0.5, accountDays: 2 });
    const leader = fake.member('Leader', { roles: [trusted] });
    const first = fake.post(newcomer, rides, 'crypto', { mentions: crowd });
    const second = fake.post(newcomer, rides, '', { images: ['win.png'] });
    const third = fake.post(leader, drivers, 'crypto @everyone', { mentions: crowd });
    await until(() => store.alertForMessage(third), 'the last alert');
    assert.deepEqual(store.alertForMessage(first)!.reasons.map(r => r.rule), ['money_bait', 'mass_ping']);
    assert.equal(store.alertForMessage(first)!.score, 90);
    assert.deepEqual(store.alertForMessage(second)!.reasons.map(r => r.rule), ['new_member_image']);
    assert.match(store.alertForMessage(second)!.content!, /win\.png/);
    assert.deepEqual(store.alertForMessage(third)!.reasons.map(r => r.rule), ['money_bait']);
  });

  test('saves nothing about messages that are not flagged', async t => {
    const { fake, store, sam, rides, staff } = await watchedServer(t);
    fake.post(sam, rides, 'My address is 12 Private Road');
    fake.post(sam, rides, MEDIUM);
    await waitForAlerts(fake, staff, 1);
    const dump = store.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all().map(name => JSON.stringify(store.db.prepare(`SELECT * FROM ${name}`).all())).join();
    assert.ok(!dump.includes('Private Road'));
    assert.ok(dump.includes('WhatsApp'));
  });
});

describe('who gets pinged', () => {
  test('medium pings media, high pings staff and media', async t => {
    const { fake, sam, rides, staff, staffRole, mediaRole } = await watchedServer(t);
    fake.post(sam, rides, MEDIUM);
    fake.post(sam, rides, HIGH);
    const [medium, high] = await waitForAlerts(fake, staff, 2);
    assert.equal(medium.content, `<@&${mediaRole}>`);
    assert.deepEqual(medium.allowed_mentions, { parse: [], roles: [mediaRole] });
    assert.equal(high.content, `<@&${staffRole}> <@&${mediaRole}>`);
    assert.deepEqual(high.allowed_mentions.roles, [staffRole, mediaRole]);
  });

  test('a role on both lists is pinged once', async t => {
    const { fake, store, sam, rides, staff, staffRole } = await watchedServer(t);
    store.set('mediaRoles', [staffRole]);
    fake.post(sam, rides, HIGH);
    assert.equal((await waitForAlerts(fake, staff, 1))[0].content, `<@&${staffRole}>`);
  });

  test('low is saved but not posted', async t => {
    const { fake, store, sam, rides, staff } = await watchedServer(t);
    const low = fake.post(sam, rides, LOW);
    fake.post(sam, rides, MEDIUM);
    await waitForAlerts(fake, staff, 1);
    assert.equal(alerts(fake, staff).length, 1);
    assert.equal(store.alertForMessage(low)!.level, 'low');
  });

  test('trial mode posts without pinging anyone', async t => {
    const { fake, sam, rides, staff } = await watchedServer(t, { trial: true });
    fake.post(sam, rides, HIGH);
    const [alert] = await waitForAlerts(fake, staff, 1);
    assert.ok(!alert.content);
    assert.deepEqual(alert.allowed_mentions, { parse: [], roles: [] });
    assert.match(everything(alert), /trial/i);
  });

  test('flagged text cannot ping, open a link or break out of its box', async t => {
    const { fake, rides, staff } = await watchedServer(t);
    const trickster = fake.member('**Sam** ``` @everyone');
    fake.post(trickster, rides, '``` @everyone <@&1> [click](https://evil.example) crypto text me ```');
    const [alert] = await waitForAlerts(fake, staff, 1);
    const { description } = alert.embeds[0];
    assert.equal(description.match(/```/g).length, 2, 'only the box itself may use ```');
    assert.deepEqual(alert.allowed_mentions.parse, []);
    assert.ok(!alert.content.includes('everyone'));
  });

  test('fits a message of the longest length Discord allows', async t => {
    const { fake, rides, staff } = await watchedServer(t);
    fake.post(fake.member('x'.repeat(32)), rides, `crypto text me ${'`w '.repeat(1328)}`);
    const [alert] = await waitForAlerts(fake, staff, 1);
    assert.match(alert.embeds[0].description, /…/);
  });
});

describe('when the staff channel is unavailable', () => {
  test('keeps the alert and posts it once when the channel works again', async t => {
    const { fake, bot, store, sam, rides, staff, errors } = await watchedServer(t, { expectErrors: true });
    fake.fail('POST', new RegExp(`/channels/${staff}/messages`), 403, 50013);
    const id = fake.post(sam, rides, HIGH);
    await until(() => errors.length > 0, 'the failure to be logged');
    assert.equal(store.alertForMessage(id)!.staffMessageId, null);
    await bot.tick();
    assert.equal(alerts(fake, staff).length, 0);
    fake.recover();
    await bot.tick();
    await bot.tick();
    assert.equal(alerts(fake, staff).length, 1);
    assert.ok(!errors.join().includes('nitro') && !errors.join().includes(sam.id));
  });

  test('waits when no staff channel has been chosen', async t => {
    const { fake, bot, store, sam, rides, staff, errors } = await watchedServer(t, { expectErrors: true, prepare: (_, store) => store.set('staffChannelId', null) });
    const id = fake.post(sam, rides, HIGH);
    await until(() => store.alertForMessage(id) && errors.length, 'the alert');
    assert.match(errors.join(), /staff channel/i);
    store.set('staffChannelId', staff);
    await bot.tick();
    assert.equal(alerts(fake, staff).length, 1);
  });

  test('one alert that cannot be posted does not block the next', async t => {
    const { fake, bot, sam, rides, staff } = await watchedServer(t, { expectErrors: true });
    fake.fail('POST', new RegExp(`/channels/${staff}/messages`), 403, 50013, 1);
    fake.post(sam, rides, HIGH);
    fake.post(sam, rides, MEDIUM);
    await waitForAlerts(fake, staff, 1);
    await bot.tick();
    assert.equal(alerts(fake, staff).length, 2);
  });

  test('does not post twice when Discord saves the post but its answer is lost', async t => {
    const { fake, bot, store, sam, rides, staff, errors } = await watchedServer(t, { expectErrors: true });
    fake.fail('POST', new RegExp(`/channels/${staff}/messages`), 500, 0, 1, { afterwards: true });
    const id = fake.post(sam, rides, HIGH);
    await until(() => errors.length > 0, 'the failure to be logged');
    await bot.tick();
    assert.equal(alerts(fake, staff).length, 1);
    assert.equal(store.alertForMessage(id)!.staffMessageId, alerts(fake, staff)[0].id);
  });

  test('finishes saving a message that arrived just before Herald stops', async t => {
    const { fake, bot, sam, rides, staff } = await watchedServer(t);
    const arrived = new Promise(resolve => bot.client.once(Events.MessageCreate, resolve));
    fake.post(sam, rides, HIGH);
    await arrived;
    await bot.stop();
    assert.equal(alerts(fake, staff).length, 1);
  });
});
