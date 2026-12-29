import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

// The bot's files import each other as .js. Node runs them as .ts.
registerHooks({ resolve: (name, context, next) => next(name.startsWith('.') ? name.replace(/\.js$/, '.ts') : name, context) });
const { check, weigh, POSTS } = await import('../src/kit/check.ts');

// The table of expected results in the bot's design doc, for the posts these pages can show.
const EXPECTED: [string, number, number, string][] = [
  ['Free MacBook, DM me your number', 2, 1, 'high'],
  ['Giving away my MacBook for free, dm me', 700, 1, 'medium'],
  ['Giving away my MacBook for free, dm me', 700, 4, 'high'],
  ['Earn $500/week from home, WhatsApp me', 400, 1, 'medium'],
  ['free nitro https://dlscord-gift.com/x', 900, 1, 'high'],
  ['f r e e MacBook dm me', 60, 1, 'high'],
  ['Selling 2 concert tickets $80 each, text 949-555-0100', 3, 1, 'medium'],
  ['Selling 2 concert tickets $80 each, text 949-555-0100', 400, 1, 'low'],
  ['Selling my old desk, dm me', 400, 1, 'none'],
  ['Need a ride from Middle Earth, text me at 949-555-0100', 1, 1, 'none'],
  ['Free dinner at fellowship tonight!', 1, 1, 'none'],
  ['Free iPhone charger in the lost and found', 400, 1, 'low'],
];
for (const [text, days, channels, level] of EXPECTED) {
  test(`"${text}" after ${days} days in ${channels} channels is ${level}`, () => assert.equal(check({ text, days, channels }).level, level));
}

test('the sample alert scores 94, as in the design doc', () => {
  const result = check(POSTS[0]);
  assert.equal(result.score, 94);
  assert.deepEqual(result.reasons.map(reason => [reason.rule, reason.points]), [['pricey_giveaway', 40], ['repeat_many', 45], ['asks_dm', 15]]);
});

test('the sample posts cover every level', () => assert.deepEqual(new Set(POSTS.map(post => check(post).level)), new Set(['none', 'low', 'medium', 'high'])));

test('words carry the points of the rule they set off', () => {
  const heavy = (post: { text: string; days: number; channels: number }) => weigh(post.text, check(post).reasons).filter(part => part.points).map(part => part.word);
  assert.deepEqual(heavy(POSTS[0]), ['Giving', 'away', 'MacBook', 'for', 'free,', 'dm']);
  assert.deepEqual(heavy(POSTS[1]), ['free', 'nitro', 'https://dlscord-gift.com/x']);
  assert.deepEqual(heavy(POSTS[4]), []);
});

test('empty and very long posts are fine', () => {
  assert.equal(check({ text: '', days: 0, channels: 1 }).level, 'none');
  assert.equal(weigh('', []).length, 0);
  assert.ok(check({ text: 'free macbook '.repeat(500), days: 1, channels: 1 }).score > 0);
});
