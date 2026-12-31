import assert from 'node:assert/strict';
import { describe, test, type TestContext } from 'node:test';
import { DEFAULT_POINTS } from '../src/rules.js';
import { alertsIn, flag, watchedServer } from './harness.js';

async function tuning(t: TestContext, options = {}) {
  const world = await watchedServer(t, options);
  const admin = world.fake.member('Boss', { manageServer: true });
  const words = (action: string, list: string, entry?: string, level?: string) =>
    world.fake.command(admin, 'words', { action, list, ...(entry === undefined ? {} : { entry }), ...(level ? { level } : {}) });
  return { ...world, admin, words };
}

describe('/herald words', () => {
  test('a harmful word flags the next message, and removing it stops that', async t => {
    const world = await tuning(t);
    const { fake, store, sam, rides, staff, words } = world;
    const added = await words('add', 'harmful', 'Bad  Wörd', 'medium');
    assert.ok(added.isPrivate);
    assert.match(added.text, /bad word/);
    await flag(world, sam, rides, 'that is a b а d word');
    await flag(world, sam, rides, 'such a BAD WORD here');
    assert.match(alertsIn(fake, staff)[0].embeds[0].title, /MEDIUM/);
    const before = alertsIn(fake, staff).length;
    assert.match((await words('remove', 'harmful', 'bad word')).text, /removed/i);
    await flag(world, sam, rides, 'another bad word');
    assert.equal(alertsIn(fake, staff).length, before);
    assert.deepEqual(store.terms('harmful'), []);
  });

  test('uses medium when no level is given, and can change the level', async t => {
    const { store, words } = await tuning(t);
    await words('add', 'harmful', 'grr');
    assert.equal(store.terms('harmful')[0].level, 'medium');
    assert.match((await words('add', 'harmful', 'grr', 'high')).text, /changed/i);
    assert.equal(store.terms('harmful')[0].level, 'high');
  });

  test('a safe phrase stops a match', async t => {
    const world = await tuning(t);
    const { fake, sam, rides, staff, words } = world;
    await words('add', 'safe_phrase', 'Crypto Joe');
    await flag(world, sam, rides, 'Crypto Joe says text me about the retreat');
    assert.equal(alertsIn(fake, staff).length, 0);
  });

  test('a known-good site is reduced to its domain and stops a match', async t => {
    const world = await tuning(t);
    const { store, sam, rides, words } = world;
    await flag(world, sam, rides, 'Sign up at https://ourchurch.example/one');
    assert.equal(store.alert(1)!.level, 'low');
    assert.match((await words('add', 'good_site', 'https://www.OurChurch.example/give?x=1')).text, /ourchurch\.example/);
    await flag(world, sam, rides, 'Sign up at https://ourchurch.example/two');
    assert.equal(store.alert(2), null);
  });

  test('explains entries it cannot use', async t => {
    const { store, words } = await tuning(t);
    assert.match((await words('add', 'harmful')).text, /type the entry/i);
    for (const entry of ['...', 'a', '\u200b']) assert.match((await words('add', 'harmful', entry)).text, /at least/i, JSON.stringify(entry));
    assert.match((await words('add', 'good_site', 'not a site')).text, /doesn't look like a site/i);
    assert.match((await words('add', 'good_site', 'dlscord.com')).text, /imitates/i);
    assert.deepEqual([...store.terms('harmful'), ...store.terms('good_site')], []);
    await words('add', 'safe_phrase', 'free hugs');
    assert.match((await words('add', 'safe_phrase', 'FREE HUGS')).text, /already/i);
    assert.match((await words('remove', 'safe_phrase', 'nothing')).text, /isn't on/i);
  });

  test('accepts one emoji and one Chinese word', async t => {
    const { store, words } = await tuning(t);
    await words('add', 'harmful', '🔪');
    await words('add', 'harmful', '赌博');
    assert.equal(store.terms('harmful').length, 2);
  });

  test('lists entries, over several messages if needed', async t => {
    const { store, words } = await tuning(t);
    assert.match((await words('list', 'harmful')).text, /empty/i);
    for (let i = 0; i < 300; i++) store.addTerm('harmful', `long test entry ${i}`, 'low');
    const reply = await words('list', 'harmful');
    assert.ok(reply.isPrivate && reply.followUps.length > 0);
    for (let i = 0; i < 300; i++) assert.ok(reply.text.includes(`long test entry ${i}`));
  });

  test('entries cannot break the reply', async t => {
    const { store, words } = await tuning(t);
    await words('add', 'safe_phrase', '**x** `y` @everyone');
    const { text } = await words('list', 'safe_phrase');
    assert.ok(!text.includes('**x**'), text);
    assert.equal(store.terms('safe_phrase').length, 1);
  });
});

describe('/herald points', () => {
  test('lists every rule with its current and default points', async t => {
    const { fake, store, admin } = await tuning(t);
    store.set('points', { money_bait: 50 });
    const { text, isPrivate } = await fake.command(admin, 'points');
    assert.ok(isPrivate);
    assert.match(text, /money bait: \*\*50\*\* \(default 30\)/);
    assert.match(text, /selling something: 20/);
    assert.equal(text.split('\n').filter(line => line.startsWith('- ')).length, Object.keys(DEFAULT_POINTS).length);
  });

  test('changes the next score, and reset restores the default', async t => {
    const world = await tuning(t);
    const { fake, store, admin, sam, rides } = world;
    await fake.command(admin, 'points', { rule: 'selling', points: 80 });
    await flag(world, sam, rides, 'selling my old desk');
    assert.deepEqual([store.alert(1)!.level, store.alert(1)!.score], ['high', 80]);
    assert.match((await fake.command(admin, 'points', { rule: 'selling', reset: true })).text, /20/);
    assert.deepEqual(store.get('points'), {});
    await flag(world, sam, rides, 'selling my old chair');
    assert.equal(store.alert(2), null);
  });

  test('zero turns a rule off', async t => {
    const world = await tuning(t);
    await world.fake.command(world.admin, 'points', { rule: 'money_bait', points: 0 });
    await flag(world, world.sam, world.rides, 'crypto');
    assert.equal(world.store.alert(1), null);
  });

  test('explains missing or conflicting choices', async t => {
    const { fake, store, admin } = await tuning(t);
    assert.match((await fake.command(admin, 'points', { points: 5 })).text, /choose a rule/i);
    assert.match((await fake.command(admin, 'points', { rule: 'selling', points: 5, reset: true })).text, /not both/i);
    assert.match((await fake.command(admin, 'points', { rule: 'selling' })).text, /selling something: 20/);
    assert.deepEqual(store.get('points'), {});
    await assert.rejects(async () => fake.command(admin, 'points', { rule: 'selling', points: 101 }), /out of range/);
    await assert.rejects(async () => fake.command(admin, 'points', { rule: 'made_up', points: 1 }), /not a choice/);
  });
});

test('/herald trial shows and changes trial mode', async t => {
  const { fake, store, admin } = await tuning(t, { trial: true });
  assert.match((await fake.command(admin, 'trial')).text, /is on/i);
  assert.match((await fake.command(admin, 'trial', { mode: 'off' })).text, /is now off/i);
  assert.equal(store.get('trial'), false);
  assert.match((await fake.command(admin, 'trial', { mode: 'on' })).text, /is now on/i);
  assert.equal(store.get('trial'), true);
});

test('needs Manage Server', async t => {
  const { fake, store, helper } = await tuning(t);
  for (const [name, options] of [['words', { action: 'add', list: 'harmful', entry: 'xyz' }], ['points', { rule: 'selling', points: 0 }], ['trial', { mode: 'on' }]] as const) {
    assert.match((await fake.command(helper, name, options)).text, /Manage Server/);
  }
  assert.deepEqual([store.terms('harmful'), store.get('points'), store.get('trial')], [[], {}, false]);
});
