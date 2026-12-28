import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { DEFAULT_RULES, score, type Rules, type ScoreInput } from '../src/score.js';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 28);
type Options = Partial<Omit<ScoreInput, 'text'>> & { days?: number; accountDays?: number };
const input = (text: string, { days = 60, accountDays = 999, ...rest }: Options = {}): ScoreInput => ({
  text, at: NOW, joinedAt: NOW - days * DAY, accountCreatedAt: NOW - accountDays * DAY,
  attachments: [], pings: 0, pingsEveryone: false, channels: 1, copiesInChannel: 1, trusted: false, ...rest,
});
const rules = (changes: Partial<Rules> = {}): Rules => ({ ...DEFAULT_RULES, ...changes });
const named = (text: string, options?: Options, r = DEFAULT_RULES) => score(input(text, options), r).reasons.map(reason => reason.rule);
const image = ['photo.png:1000'];

describe('PRD expected results', () => {
  const rows: [text: string, options: Options, level: string][] = [
    ['Free MacBook, DM me your number', { days: 2 }, 'high'],
    ['Giving away my MacBook for free, dm me', { days: 700 }, 'medium'],
    ['Giving away my MacBook for free, dm me', { days: 700, channels: 4 }, 'high'],
    ['Earn $500/week from home, WhatsApp me', { days: 400 }, 'medium'],
    ['free nitro https://dlscord-gift.com/x', { days: 900 }, 'high'],
    ['f r e e MacBook dm me', { days: 60 }, 'high'],
    ['Selling 2 concert tickets $80 each, text 949-555-0100', { days: 3 }, 'medium'],
    ['Selling 2 concert tickets $80 each, text 949-555-0100', { days: 400 }, 'low'],
    ['', { days: 2, attachments: image, channels: 4 }, 'high'],
    ['Retreat signups are open https://tinyurl.com/r', { days: 800, channels: 4, trusted: true }, 'low'],
    ['Selling my old desk, dm me', { days: 400 }, 'none'],
    ['Need a ride from Middle Earth, text me at 949-555-0100', { days: 1 }, 'none'],
    ['Free dinner at fellowship tonight!', { days: 1 }, 'none'],
    ['Free iPhone charger in the lost and found', { days: 400 }, 'low'],
  ];
  for (const [text, options, level] of rows) test(`${level}: "${text}" ${JSON.stringify(options)}`, () => assert.equal(score(input(text, options)).level, level));
});

describe('scams', () => {
  const rows: [text: string, options: Options, level: string][] = [
    ['Double your crypto in 24h, first 10 people only, telegram me', { days: 10 }, 'high'],
    ['Earn $500/week from home, WhatsApp me', { days: 0.2 }, 'high'],
    ['join us https://discord.gg/abc', { days: 0.5, accountDays: 3 }, 'medium'],
    ['https://bit.ly/3xyz', {}, 'low'],
    ['fr\u200Bee macb\u043Eok dm me', {}, 'high'],
    ['[https://discord.com/gift](https://evil.example/x)', { days: 900 }, 'high'],
    ['free crypto @everyone', { pingsEveryone: true }, 'medium'],
    ['buy followers now', { copiesInChannel: 5 }, 'medium'],
    ['', { days: 400, attachments: image, channels: 4 }, 'medium'],
    ['', { days: 1, attachments: image }, 'low'],
  ];
  for (const [text, options, level] of rows) test(`${level}: "${text}" ${JSON.stringify(options)}`, () => assert.equal(score(input(text, options)).level, level));
});

describe('everyday messages are not flagged', () => {
  const rows: [text: string, options?: Options][] = [
    ['Are you free Sunday?', { days: 1 }], ['DM me if you need a ride, 3 seats'], ["Hi I'm new here! Is there a ride this Sunday?", { days: 0.1, accountDays: 2 }],
    ['Feel free to message me with prayer requests', { days: 20 }], ['Dinner is $10 each, venmo Sam', { days: 500 }], ['Sunday sheet music https://youtu.be/abc', { days: 3 }],
    ['Limited seats, first come first serve!', { days: 300 }], ['주일 예배 라이드 필요해요', { days: 1 }], ['photo 👨‍👩‍👧‍👦'], ['', { days: 1 }],
    ['Giving away my old textbooks, dm me', { days: 400 }], ['Retreat signups https://docs.google.com/forms/x', { days: 800, channels: 4, trusted: true, pingsEveryone: true }],
    ['We are investigating the sound issue', { days: 1 }], ['Praying for everyone with student loans', { days: 1 }], ['I am free after 5, call me', { days: 1 }],
    ['Free boba and free parking for newcomers, text me', { days: 0.5, accountDays: 1 }],
  ];
  for (const [text, options] of rows) test(`"${text}"`, () => assert.equal(score(input(text, options)).level, 'none'));
});

describe('levels', () => {
  for (const [points, level] of [[24, 'none'], [25, 'low'], [44, 'low'], [45, 'medium'], [74, 'medium'], [75, 'high']] as const) {
    test(`${points} points is ${level}`, () => {
      const result = score(input('selling'), rules({ points: { ...DEFAULT_RULES.points, selling: points } }));
      assert.deepEqual([result.score, result.level], [points, level]);
    });
  }
});

describe('time in the server', () => {
  const total = (days: number, accountDays = 999, text = 'selling') => score(input(text, { days, accountDays }), rules({ points: { ...DEFAULT_RULES.points, selling: 50, money_bait: 50 } })).score;
  for (const [days, expected] of [[0, 80], [0.99, 80], [1, 70], [6.99, 70], [7, 60], [29.99, 60], [30, 50], [179.99, 50], [180, 30], [2000, 30]]) {
    test(`${days} days gives ${expected}`, () => assert.equal(total(days), expected));
  }
  test('a new account adds 0.2', () => assert.deepEqual([total(0, 29.9), total(60, 29.9), total(60, 30)], [90, 60, 50]));
  test('long-time members get no discount on core rules', () => assert.equal(total(400, 999, 'crypto'), 50));
  test('an unknown join date changes nothing, except for a new account', () => {
    assert.equal(score(input('selling', { joinedAt: null })).score, 20);
    assert.equal(score(input('selling', { joinedAt: null, accountDays: 5 })).score, 24);
  });
});

describe('how rules combine', () => {
  test('supporting rules need another rule', () => assert.deepEqual(named('hurry, text me or dm me'), []));
  test('off_platform replaces asks_dm', () => assert.deepEqual(named('selling, dm me or text me'), ['selling', 'off_platform']));
  test('pricey_giveaway replaces giveaway', () => assert.deepEqual(named('giving away my ipad for free'), ['pricey_giveaway']));
  test('each rule counts once', () => assert.equal(score(input('selling selling for sale wts')).score, 20));
  test('three channels replaces two', () => {
    assert.deepEqual(named('see everyone on Sunday', { channels: 2 }), ['repeat_two']);
    assert.deepEqual(named('see everyone on Sunday', { channels: 3 }), ['repeat_many']);
    assert.deepEqual(named('see everyone on Sunday', { copiesInChannel: 3 }), ['repeat_many']);
    assert.deepEqual(named('see everyone on Sunday', { copiesInChannel: 2 }), []);
  });
  test('short repeats are ignored unless they have a link or attachment', () => {
    assert.deepEqual(named('lol', { copiesInChannel: 5, channels: 5 }), []);
    assert.deepEqual(named('12345678901234', { channels: 3 }), []);
    assert.deepEqual(named('123456789012345', { channels: 3 }), ['repeat_many']);
    assert.ok(named('https://t.co/a', { channels: 3 }).includes('repeat_many'));
    assert.ok(named('', { channels: 3, attachments: image }).includes('repeat_many'));
  });
  test('five pings count as a mass ping, four do not', () => {
    assert.deepEqual(named('hi', { pings: 5 }), ['mass_ping']);
    assert.deepEqual(named('hi', { pings: 4 }), []);
  });
  test('trusted roles skip only repeats and mass pings', () => {
    assert.deepEqual(named('selling crypto to the whole group', { trusted: true, channels: 5, pings: 9, pingsEveryone: true }), ['selling', 'money_bait']);
  });
  test('a trusted or long-time account posting a fake link is still high', () => {
    for (const options of [{ trusted: true, days: 2000 }, { days: 2000 }]) assert.equal(score(input('nice https://dlscord-gift.com', options)).level, 'high');
  });
  test('an image only counts for members under 7 days', () => {
    assert.deepEqual(named('', { attachments: image, days: 6.9 }), ['new_member_image']);
    assert.deepEqual(named('', { attachments: image, days: 7 }), []);
    assert.deepEqual(named('our retreat photo', { attachments: image, days: 1 }), []);
    assert.deepEqual(named('', { attachments: image, joinedAt: null }), []);
  });
  test('turning a rule off with 0 points removes it', () => assert.deepEqual(named('selling, dm me', {}, rules({ points: { ...DEFAULT_RULES.points, selling: 0 } })), []));
});

describe('admin lists', () => {
  const harmful = [{ value: 'badword', level: 'medium' as const }, { value: 'go away now', level: 'high' as const }, { value: '나쁜말', level: 'low' as const }, { value: 'c++ (x', level: 'low' as const }];
  const level = (text: string, options?: Options) => score(input(text, options), rules({ harmful })).level;
  test('flags a whole word at its level, for anyone', () => assert.equal(level('you BADWORD!', { days: 2000, trusted: true }), 'medium'));
  test('flags a disguised word', () => assert.equal(level('b a d w o r d'), 'medium'));
  test('ignores a word that only contains it', () => assert.equal(level('badwording is fine'), 'none'));
  test('matches phrases', () => assert.equal(level('please go   away now'), 'high'));
  test('matches Korean inside a longer word', () => assert.equal(level('그 나쁜말이야'), 'low'));
  test('treats symbols as plain text', () => assert.equal(level('learn c++ (x here'), 'low'));
  test('uses the highest level when several match, as one reason', () => {
    const result = score(input('badword go away now'), rules({ harmful }));
    assert.equal(result.level, 'high');
    assert.deepEqual(result.reasons, [{ rule: 'harmful_word', level: 'high' }]);
  });
  test('points can raise a word above its own level', () => assert.equal(level('나쁜말 free macbook text me', { days: 1 }), 'high'));
  test('an added safe phrase is ignored', () => {
    assert.equal(score(input('free laptop repair tonight')).level, 'low');
    assert.equal(score(input('free laptop repair tonight'), rules({ safePhrases: ['free laptop repair'] })).level, 'none');
  });
  test('an added known-good site is ignored', () => {
    assert.equal(score(input('https://mychurch.org/x')).level, 'low');
    assert.equal(score(input('https://mychurch.org/x'), rules({ goodSites: ['mychurch.org'] })).level, 'none');
  });
});

test('stays fast on long hostile messages', () => {
  const started = performance.now();
  for (const word of ['free ', 'giving away ', '$1 ', '949-', '[a](', 'a@']) score(input(word.repeat(Math.floor(4000 / word.length))));
  assert.ok(performance.now() - started < 500, `${performance.now() - started} ms`);
});
