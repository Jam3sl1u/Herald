import assert from 'node:assert/strict';
import { describe, test, type TestContext } from 'node:test';
import { DEFAULT_POINTS, type PointRule } from '../src/rules.js';
import { until } from './fake-discord.js';
import { alertsIn, settled, watchedServer } from './harness.js';
import { Random } from './random.js';

const setup = async (t: TestContext) => {
  const world = await watchedServer(t);
  const admin = world.fake.member('Admin', { manageServer: true });
  const words = (action: string, list: string, entry?: string, level?: string) => world.fake.command(admin, 'words', { action, list, ...(entry === undefined ? {} : { entry }), ...(level ? { level } : {}) });
  return { ...world, admin, words };
};

describe('entries people might type', () => {
  for (const [typed, saved] of [
    ['  Bad   Word ', 'bad word'], ['BÄD', null], ['f r e e', 'free'], ['ｂａｄｗｏｒｄ', 'badword'], ['bad\u200bword', 'badword'], ['坏', null], ['坏人', '坏人'], ['🖕', '🖕'], ['c++', 'c++'], ['100%', '100%'], ['$$$', null], ['a', null], ['7', null], ['', null], ['   ', null], ['\u200b\u200b', null], ['**', null], ['. . .', null],
  ] as const) test(`harmful word ${JSON.stringify(typed)}`, async t => {
    const { store, words } = await setup(t);
    const reply = await words('add', 'harmful', typed);
    assert.ok(reply.text.length > 0 && reply.isPrivate);
    const values = store.terms('harmful').map(term => term.value);
    if (typed === 'BÄD') assert.equal(values.length, 1);
    else assert.deepEqual(values, saved === null ? [] : [saved], reply.text);
  });

  for (const [typed, saved] of [
    ['Example.org', 'example.org'], ['https://www.example.org/a/b?c', 'example.org'], ['example.org/', 'example.org'], ['example.org.', 'example.org'], ['http://user@example.org', 'example.org'], ['bücher.example', 'xn--bcher-kva.example'], ['discord.gg', 'discord.gg'],
    ['example', null], ['two words.org', null], ['*.example.org', null], ['.org', null], ['dlscord.com', null], ['discord-gifts.example', null], ['steamcomunity.com', null], ['javascript:alert(1)', null], ['org', null],
  ] as const) test(`good site ${JSON.stringify(typed)}`, async t => {
    const { store, words } = await setup(t);
    await words('add', 'good_site', typed);
    assert.deepEqual(store.terms('good_site').map(term => term.value), saved === null ? [] : [saved]);
  });

  test('whatever is accepted as harmful is then found in a message, exactly as typed', async t => {
    const { fake, bot, store, rides, staff, words } = await setup(t);
    const random = new Random(11);
    let accepted = 0;
    for (let i = 0; i < 60; i++) {
      const typed = random.text(8).toWellFormed().replaceAll('\u0000', '').trim();
      if (!typed) continue;
      await words('add', 'harmful', typed, 'high');
      const [term] = store.terms('harmful');
      if (!term) continue;
      accepted++;
      const before = alertsIn(fake, staff).length;
      fake.post(fake.member('Someone'), rides, `well ${typed} then`);
      await settled(fake, bot);
      assert.equal(alertsIn(fake, staff).length, before + 1, `accepted ${JSON.stringify(typed)} as ${JSON.stringify(term.value)}, but did not find it`);
      store.removeTerm('harmful', term.value);
    }
    assert.ok(accepted > 20, `only ${accepted} were accepted`);
  });
});

describe('long lists', () => {
  test('500 words are listed in full, over several private messages', async t => {
    const { store, words } = await setup(t);
    for (let i = 0; i < 500; i++) store.addTerm('harmful', `word number ${i} ${'*'.repeat(20)}`, 'low');
    const reply = await words('list', 'harmful');
    await until(() => Array.from({ length: 500 }, (_, i) => `word number ${i} `).every(word => reply.text.includes(word)), 'all of the words');
    assert.ok(reply.isPrivate);
  });
  test('messages are still checked quickly with 1,000 words', async t => {
    const { fake, bot, store, sam, rides, staff } = await setup(t);
    for (let i = 0; i < 1000; i++) store.addTerm('harmful', `badword${i}`, 'high');
    const started = performance.now();
    for (let i = 0; i < 100; i++) fake.post(sam, rides, `hello there number ${i}, ${'how are you '.repeat(20)}`);
    fake.post(sam, rides, 'badword999');
    await settled(fake, bot);
    assert.equal(alertsIn(fake, staff).length, 1);
    assert.ok(performance.now() - started < 2500, `${Math.round(performance.now() - started)} ms`);
  });
});

describe('points', () => {
  test('any order of changes keeps exactly what was set', async t => {
    const { fake, store, admin } = await setup(t);
    const random = new Random(3);
    const model: Record<string, number> = { ...DEFAULT_POINTS };
    for (let i = 0; i < 60; i++) {
      const rule = random.pick(Object.keys(DEFAULT_POINTS)) as PointRule;
      if (random.chance(0.3)) { await fake.command(admin, 'points', { rule, reset: true }); model[rule] = DEFAULT_POINTS[rule]; }
      else { const points = random.pick([0, 1, 50, 100, DEFAULT_POINTS[rule]]); await fake.command(admin, 'points', { rule, points }); model[rule] = points; }
      assert.deepEqual(store.rules().points, model);
    }
  });
  test('with every rule at 0, only certain scams are flagged', async t => {
    const { fake, bot, store, sam, rides, staff } = await setup(t);
    store.set('points', Object.fromEntries(Object.keys(DEFAULT_POINTS).map(rule => [rule, 0])));
    fake.post(sam, rides, 'Earn $500/week from home, WhatsApp me');
    fake.post(sam, rides, 'https://dlscord-gift.com');
    await settled(fake, bot);
    assert.equal(alertsIn(fake, staff).length, 1);
  });
  test('ten people changing different rules at once all succeed', async t => {
    const { fake, store, admin } = await setup(t);
    const rules = Object.keys(DEFAULT_POINTS).slice(0, 10) as PointRule[];
    await Promise.all(rules.map(rule => fake.command(admin, 'points', { rule, points: 7 })));
    for (const rule of rules) assert.equal(store.rules().points[rule], 7);
  });
});

test('an emoji entry, flags included, is found next to a word', async t => {
  for (const emoji of ['🔪', '🏴‍☠️', '🇦🇶']) {
    const { fake, bot, sam, rides, staff, words } = await setup(t);
    assert.match((await words('add', 'harmful', emoji, 'high')).text, /added/i, emoji);
    fake.post(sam, rides, `watch out${emoji}ok`);
    await settled(fake, bot);
    assert.equal(alertsIn(fake, staff).length, 1, emoji);
  }
});
