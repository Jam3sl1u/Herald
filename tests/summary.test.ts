import assert from 'node:assert/strict';
import { describe, test, type TestContext } from 'node:test';
import { DateTime } from 'luxon';
import { summaryDate } from '../src/summary.js';
import { GUILD_ID } from './fake-discord.js';
import { flag, watchedServer } from './harness.js';

const pacific = (text: string) => DateTime.fromISO(text, { zone: 'America/Los_Angeles' }).toMillis();
const utc = (text: string) => Date.parse(`${text}Z`);
const LOW = 'https://bit.ly/3xyz';
const MEDIUM = 'Earn $500/week from home, WhatsApp me';

test('is due from 6 pm Pacific until midnight, across both clock changes', () => {
  const cases: [string, string | null][] = [
    ['2026-07-01T00:59', null], ['2026-07-01T01:00', '2026-06-30'], ['2026-07-01T06:59', '2026-06-30'], ['2026-07-01T07:00', null],
    // Clocks go forward on March 14, 2027 and back on November 7, 2027.
    ['2027-03-14T01:59', null], ['2027-03-14T02:00', '2027-03-13'], ['2027-03-15T00:59', null], ['2027-03-15T01:00', '2027-03-14'],
    ['2027-11-07T01:00', '2027-11-06'], ['2027-11-08T01:59', null], ['2027-11-08T02:00', '2027-11-07'],
  ];
  for (const [at, expected] of cases) assert.equal(summaryDate(utc(at)), expected, at);
});

// 2026-06-30 is a Tuesday and 2026-06-29 a Monday.
async function setup(t: TestContext, start = '2026-06-30T12:00', options = {}) {
  const world = await watchedServer(t, { at: pacific(start), ...options });
  return Object.assign(world, {
    at: async (time: string) => { world.fake.now = () => pacific(time); await world.bot.tick(); await world.bot.idle(); },
    set: (time: string) => { world.fake.now = () => pacific(time); },
    summaries: () => world.fake.messagesIn(world.staff).filter(message => /summary/i.test(message.content ?? '')),
  });
}

test('lists low items at 6 pm, without text or names', async t => {
  const world = await setup(t);
  const { sam, rides, drivers, summaries, at } = world;
  const { messageId } = await flag(world, sam, rides, LOW);
  await flag(world, sam, drivers, MEDIUM);
  await at('2026-06-30T17:59');
  assert.equal(summaries().length, 0);
  await at('2026-06-30T18:00');
  const [{ content, allowed_mentions }, ...rest] = summaries();
  assert.equal(rest.length, 0);
  assert.match(content, /Tuesday, June 30/);
  assert.match(content, /1 low-risk message/);
  assert.ok(content.includes(`<#${rides}>`) && content.includes('unknown link') && content.includes(`channels/${GUILD_ID}/${rides}/${messageId}`));
  assert.ok(!content.includes('bit.ly') && !content.includes('Sam') && !content.includes(sam.id) && !content.includes(`<#${drivers}>`));
  assert.deepEqual(allowed_mentions?.parse ?? [], []);
  await at('2026-06-30T18:01');
  assert.equal(summaries().length, 1);
});

test('skips an empty day, and only lists what is new since the last one', async t => {
  const world = await setup(t);
  const { sam, rides, summaries, at, set } = world;
  await at('2026-06-30T18:00');
  assert.equal(summaries().length, 0);
  set('2026-06-30T19:00');
  await flag(world, sam, rides, LOW);
  await at('2026-07-01T18:00');
  assert.equal(summaries().length, 1);
  await at('2026-07-02T18:00');
  assert.equal(summaries().length, 1);
});

test('leaves out low items that rose', async t => {
  const world = await setup(t);
  const { sam, rides, drivers, summaries, at } = world;
  await flag(world, sam, rides, LOW);
  await flag(world, sam, drivers, LOW);
  await at('2026-06-30T18:00');
  assert.equal(summaries().length, 0);
});

test('is posted once, even after a restart, and late if Herald was off at 6 pm', async t => {
  const world = await setup(t);
  const { sam, rides, summaries, at, set } = world;
  await flag(world, sam, rides, LOW);
  await world.restart(() => set('2026-06-30T20:00'));
  await world.bot.idle();
  await at('2026-06-30T20:01');
  assert.equal(summaries().length, 1);
  await world.restart();
  await at('2026-06-30T20:05');
  assert.equal(summaries().length, 1);
});

test('tries again when posting fails', async t => {
  const world = await setup(t, undefined, { expectErrors: true });
  const { fake, sam, rides, staff, summaries, at } = world;
  await flag(world, sam, rides, LOW);
  fake.fail('POST', new RegExp(`/channels/${staff}/messages`), 403, 50013);
  await at('2026-06-30T18:00');
  fake.recover();
  await at('2026-06-30T18:01');
  await at('2026-06-30T18:02');
  assert.equal(summaries().length, 1);
});

test('splits a long list over several messages', async t => {
  const world = await setup(t);
  const { fake, bot, rides, staff, at } = world;
  const ids = Array.from({ length: 40 }, (_, i) => fake.post(fake.member(`person${i}`), rides, LOW));
  await fake.delivered();
  await bot.idle();
  await at('2026-06-30T18:00');
  const all = fake.messagesIn(staff).map(message => message.content);
  assert.ok(all.length > 1);
  for (const id of ids) assert.ok(all.join('\n').includes(id));
});

describe('on Mondays', () => {
  test('adds how many alerts each rule made and how many were deleted', async t => {
    const world = await setup(t, '2026-06-20T12:00');
    const { store, helper, sam, rides, summaries, at, set } = world;
    await flag(world, sam, rides, MEDIUM);
    set('2026-06-25T12:00');
    await flag(world, sam, rides, MEDIUM);
    await flag(world, sam, rides, 'crypto, text me');
    store.markDeleted(2, helper.id, pacific('2026-06-25T12:05'));
    store.setWarning(2, 'sent');
    await at('2026-06-28T18:00');
    assert.equal(summaries().length, 0, 'Sunday has nothing to say');
    await at('2026-06-29T18:00');
    const { content } = summaries()[0];
    assert.match(content, /money bait: 2 alerts, 1 deleted/);
    assert.match(content, /moves people to text, email or another app: 2 alerts, 1 deleted/);
  });

  test('is posted even when there was nothing at all', async t => {
    const { summaries, at } = await setup(t, '2026-06-29T12:00');
    await at('2026-06-29T18:00');
    assert.match(summaries()[0].content, /no alerts in the past 7 days/i);
  });
});

test('reminds staff when trial mode has been on for more than a week', async t => {
  const world = await setup(t, '2026-06-22T12:00', { trial: true });
  const { fake, store, summaries, at } = world;
  await at('2026-06-22T18:00');
  await at('2026-06-29T18:00');
  assert.doesNotMatch(summaries()[0].content, /trial mode has been on/i);
  assert.match(summaries()[1].content, /trial mode has been on for 7 days/i);
  const admin = fake.member('Boss', { manageServer: true });
  await fake.command(admin, 'trial', { mode: 'off' });
  await at('2026-07-06T18:00');
  assert.doesNotMatch(summaries()[2].content, /trial/i);
  await fake.command(admin, 'trial', { mode: 'on' });
  await at('2026-07-13T17:00');
  await fake.command(admin, 'trial', { mode: 'on' });
  await at('2026-07-13T18:00');
  assert.match(summaries()[3].content, /trial mode has been on for 7 days/i, 'turning on something already on does not reset it');
  assert.ok(store.get('trial'));
});
