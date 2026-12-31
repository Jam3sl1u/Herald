import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { alertsIn, settled, watchedServer } from './harness.js';

const MINUTE = 60_000;
const MEDIUM = 'Earn $500/week from home, WhatsApp me';
const HIGH = 'free nitro https://dlscord-gift.com/x';
const LOW = 'https://bit.ly/3xyz';
const HARMLESS = 'See everyone at small group tonight!';
const links = (alert: any): string[] => [...JSON.stringify(alert.embeds).matchAll(/channels\/\d+\/\d+\/(\d+)\)/g)].map(match => match[1]);

describe('repeats', () => {
  test('four copies make one alert with a link to each', async t => {
    const { fake, bot, store, sam, rides, drivers, unwatched, staff } = await watchedServer(t, { prepare: () => {} });
    store.watch([unwatched]);
    const copies = [rides, drivers, unwatched, rides].map(channel => fake.post(sam, channel, MEDIUM));
    await settled(fake, bot);
    const [alert, ...rest] = alertsIn(fake, staff);
    assert.equal(rest.length, 0);
    assert.deepEqual(links(alert), copies);
    assert.match(JSON.stringify(alert.embeds), /Posted 4 times in 3 channels/);
    assert.match(JSON.stringify(alert.embeds), /same message posted 3\+ times/);
    assert.equal(store.copies(1).length, 4);
  });

  test('includes copies posted before the message was flagged', async t => {
    const { fake, bot, sam, rides, drivers, unwatched, store, staff } = await watchedServer(t);
    store.watch([unwatched]);
    const text = 'Please everyone read my story about this';
    const copies = [rides, drivers, unwatched].map(channel => fake.post(sam, channel, text));
    await settled(fake, bot);
    assert.equal(alertsIn(fake, staff).length, 1);
    assert.deepEqual(links(alertsIn(fake, staff)[0]), copies);
  });

  test('adds to a claimed alert too', async t => {
    const { fake, bot, store, sam, helper, rides, drivers, staff } = await watchedServer(t);
    fake.post(sam, rides, MEDIUM);
    await settled(fake, bot);
    store.claim(1, helper.id);
    fake.post(sam, drivers, MEDIUM);
    await settled(fake, bot);
    assert.equal(alertsIn(fake, staff).length, 1);
    assert.equal(store.copies(1).length, 2);
    assert.equal(store.alert(1)!.claimedBy, helper.id);
  });

  test('starts a new alert for another person, after 10 minutes, or once the first was deleted', async t => {
    const { fake, bot, store, sam, helper, rides, staff } = await watchedServer(t);
    const start = fake.now();
    fake.post(sam, rides, MEDIUM);
    fake.post(fake.member('Alex'), rides, MEDIUM);
    fake.now = () => start + 11 * MINUTE;
    fake.post(sam, rides, MEDIUM);
    await settled(fake, bot);
    assert.equal(alertsIn(fake, staff).length, 3);
    store.markDeleted(3, helper.id, fake.now());
    fake.post(sam, rides, MEDIUM);
    await settled(fake, bot);
    assert.equal(alertsIn(fake, staff).length, 4);
  });

  test('shows a count when there are too many links to fit', async t => {
    const { fake, bot, store, sam, rides, staff } = await watchedServer(t);
    for (let i = 0; i < 60; i++) fake.post(sam, rides, MEDIUM);
    await settled(fake, bot);
    const [alert] = alertsIn(fake, staff);
    assert.match(JSON.stringify(alert.embeds), /Posted 60 times/);
    const shown = links(alert).length;
    assert.ok(shown >= 5);
    assert.match(JSON.stringify(alert.embeds), new RegExp(`and ${60 - shown} more`));
    assert.equal(store.unsynced().length, 0);
  });
});

describe('edits', () => {
  test('flags a clean message edited into a scam', async t => {
    const { fake, bot, sam, rides, staff } = await watchedServer(t);
    const id = fake.post(sam, rides, HARMLESS);
    await settled(fake, bot);
    assert.equal(alertsIn(fake, staff).length, 0);
    fake.edit(id, HIGH);
    await settled(fake, bot);
    assert.match(alertsIn(fake, staff)[0].embeds[0].title, /HIGH/);
  });

  test('flags an edit to a message posted before Herald started', async t => {
    const { fake, bot, sam, rides, staff } = await watchedServer(t);
    const id = fake.post(sam, rides, HARMLESS, { at: Date.now() - 5 * 86_400_000, silent: true });
    fake.edit(id, HIGH);
    await settled(fake, bot);
    assert.equal(alertsIn(fake, staff).length, 1);
  });

  test('keeps a scam flagged, with its original text, after it is edited into something harmless', async t => {
    const { fake, bot, store, sam, rides, drivers, staff } = await watchedServer(t);
    fake.post(sam, drivers, HARMLESS);
    const id = fake.post(sam, rides, HIGH);
    await settled(fake, bot);
    fake.edit(id, HARMLESS);
    await settled(fake, bot);
    const [alert, ...rest] = alertsIn(fake, staff);
    assert.equal(rest.length, 0);
    assert.match(alert.embeds[0].title, /HIGH/);
    assert.ok(alert.embeds[0].description.includes(HIGH));
    assert.match(alert.embeds[0].description, /edited/i);
    assert.deepEqual(store.copies(1).map(copy => copy.messageId), [id], 'harmless copies must not join the alert');
  });

  test('shows both texts when an edit raises the level', async t => {
    const { fake, bot, store, sam, rides, staff } = await watchedServer(t);
    const id = fake.post(sam, rides, MEDIUM);
    await settled(fake, bot);
    fake.edit(id, HIGH);
    await settled(fake, bot);
    const [alert] = alertsIn(fake, staff);
    assert.match(alert.embeds[0].title, /HIGH/);
    assert.ok(alert.embeds[0].description.includes(MEDIUM) && alert.embeds[0].description.includes(HIGH));
    assert.equal(store.alert(1)!.edited, true);
  });

  test('a link preview changes nothing', async t => {
    const { fake, bot, sam, rides, staff } = await watchedServer(t);
    const flagged = fake.post(sam, rides, HIGH);
    const fine = fake.post(sam, rides, HARMLESS);
    await settled(fake, bot);
    const before = fake.requests.length;
    fake.preview(flagged);
    fake.preview(fine);
    await settled(fake, bot);
    assert.equal(fake.requests.length, before);
    assert.doesNotMatch(alertsIn(fake, staff)[0].embeds[0].description, /edited/i);
  });
});

describe('when the level rises', () => {
  test('pings once more', async t => {
    const { fake, bot, store, sam, rides, drivers, unwatched, staff, staffRole, mediaRole } = await watchedServer(t);
    store.watch([unwatched]);
    fake.post(sam, rides, MEDIUM);
    await settled(fake, bot);
    fake.post(sam, drivers, MEDIUM);
    fake.post(sam, unwatched, MEDIUM);
    fake.post(sam, rides, MEDIUM);
    await settled(fake, bot);
    const [alert, ping, ...rest] = fake.messagesIn(staff);
    assert.equal(rest.length, 0);
    assert.match(alert.embeds[0].title, /HIGH/);
    assert.deepEqual(ping.allowed_mentions.roles, [staffRole, mediaRole]);
    assert.match(ping.content, /now high/i);
    assert.equal(ping.message_reference.message_id, alert.id);
  });

  test('posts a low item once it becomes medium or high', async t => {
    const { fake, bot, sam, rides, drivers, staff, mediaRole } = await watchedServer(t);
    fake.post(sam, rides, LOW);
    await settled(fake, bot);
    assert.equal(fake.messagesIn(staff).length, 0);
    fake.post(sam, drivers, LOW);
    await settled(fake, bot);
    const [alert, ...rest] = fake.messagesIn(staff);
    assert.equal(rest.length, 0);
    assert.match(alert.embeds[0].title, /MEDIUM/);
    assert.equal(alert.content, `<@&${mediaRole}>`);
  });

  test('never pings in trial mode, or for trial alerts after it ends', async t => {
    const { fake, bot, store, sam, rides, drivers, staff } = await watchedServer(t, { trial: true });
    fake.post(sam, rides, MEDIUM);
    fake.post(sam, drivers, MEDIUM);
    await settled(fake, bot);
    store.set('trial', false);
    fake.post(sam, drivers, MEDIUM);
    await settled(fake, bot);
    assert.equal(fake.messagesIn(staff).length, 1);
  });
});

test('posts a fresh copy, without pinging, when someone deleted the alert post', async t => {
  const { fake, bot, sam, rides, staff } = await watchedServer(t);
  fake.post(sam, rides, HIGH);
  await settled(fake, bot);
  fake.remove(alertsIn(fake, staff)[0].id);
  fake.post(sam, rides, HIGH);
  await settled(fake, bot);
  const [alert, ...rest] = fake.messagesIn(staff);
  assert.equal(rest.length, 0);
  assert.ok(!alert.content);
  assert.equal(links(alert).length, 2);
});
