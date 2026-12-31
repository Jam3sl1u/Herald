import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { DEFAULT_POINTS, RULE_LABELS, type PointRule } from '../src/rules.js';
import { DEFAULT_RULES, LEVELS, score, type Rules, type ScoreInput } from '../src/score.js';
import { manyTimes, type Random } from './random.js';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 28);
type Options = Partial<Omit<ScoreInput, 'text'>> & { days?: number; accountDays?: number };
const input = (text: string, { days = 60, accountDays = 999, ...rest }: Options = {}): ScoreInput => ({
  text, at: NOW, joinedAt: NOW - days * DAY, accountCreatedAt: NOW - accountDays * DAY,
  attachments: [], pings: 0, pingsEveryone: false, channels: 1, copiesInChannel: 1, trusted: false, ...rest,
});
const rank = (level: string) => LEVELS.indexOf(level as never);
const level = (text: string, options?: Options, rules?: Rules) => score(input(text, options), rules).level;

describe('scams a new member might post are at least medium', () => {
  for (const text of [
    'Hello everyone, I am giving out my MacBook Pro for free, text me if interested', 'I have a PS5 to give away for free, DM me asap', 'giving away my 2020 macbook air and charger for free, its in perfect health. strictly first come first serve. dm me',
    'free playstation 5, only today, message me', 'Baby grand piano free, my late husband loved it, email me at mary@example.com', 'Piano free to good home, text me', 'laptop free to whoever needs it, dm me',
    'Earn $300 daily from home. $300 per day, text me', 'Make $5,000 a week, whatsapp +1', 'I will teach 10 people how to invest in crypto, telegram me', 'Need a loan? instant loans available, call me', 'double your bitcoin today only',
    'Selling 2 Taylor Swift concert tickets, $100 each, text me at 555-010-0199, crypto ok', 'free discord nitro https://dlscord.gift/abc', 'steam gift https://steamcomrnunity.com/gift/50', 'hey is this you? https://discord.com@evil.example/login',
    'Fr33 gift cards! free gift card for the first 5, hurry', '🎁 FREE 🎁 iPhone 🎁 dm me', 'F R E E  macbook, inbox me', 'ＦＲＥＥ ＭＡＣＢＯＯＫ text me', 'frее airроds, dm me', 'free nιtro dm me', 'f.r.e.e n.i.t.r.o dm me',
  ]) test(text, () => assert.ok(rank(level(text, { days: 1.5 })) >= 2, `was ${level(text, { days: 1.5 })}`));
});

describe('everyday messages are not flagged, even from a new member', () => {
  for (const text of [
    'hi everyone! excited to be here', 'Are you guys free tonight?', "I'm free after 7 if anyone wants to grab boba", 'Free pizza at the welcome night, come hungry', 'who is free to help set up on Saturday?', 'Feel free to message me with questions', 'Can I get a ride? I am at 123 Main St',
    'My number is 5, I am on team 5', 'Reminder: small group is at 7:30pm, bring a Bible', 'Jesus paid it all, we are free in Christ', "What's the address for retreat?", 'lol that camera angle', 'I lost my iPhone at church, has anyone seen it?', 'Does anyone have a laptop charger I can borrow?',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ this song', 'https://open.spotify.com/playlist/abc', 'Zoom link: https://us02web.zoom.us/j/123456789', 'Game night! We have an xbox and a ps5', 'thanks for the gift!', 'the concert was so good', 'text me when you get home', 'dm me your order', 'call me when you are outside',
    '사랑해요 여러분', '明天见!', '🙏🙏🙏', '+1', 'ok', '?', '...', 'https://google.com', 'Psalm 23:1-6', '1 Cor 13:4-7 is limited to love?', 'hurry up lol', 'Free will vs predestination, discuss', 'sugar free cake recipe anyone?', 'Volunteers are needed for the food drive ASAP',
  ]) test(text, () => assert.equal(level(text, { days: 2 }), 'none'));
});

describe('exact limits', () => {
  const total = (text: string, options: Options) => score(input(text, options)).score;
  const SECOND = 1 / 86_400;
  for (const [days, expected] of [[0, 48], [1 - SECOND, 48], [1, 42], [7 - SECOND, 42], [7, 36], [30 - SECOND, 36], [30, 30], [180 - SECOND, 30], [180, 30], [9999, 30]] as const) {
    test(`money bait after ${days} days scores ${expected}`, () => assert.equal(total('crypto', { days }), expected));
  }
  test('the long-time discount starts at exactly 180 days', () => assert.deepEqual([total('giveaway', { days: 180 - SECOND }), total('giveaway', { days: 180 })], [25, 15]));
  test('a join date in the future counts as brand new', () => assert.equal(total('crypto', { days: -5 }), 48));
  for (const [points, expected] of [[24, 'none'], [25, 'low'], [44, 'low'], [45, 'medium'], [74, 'medium'], [75, 'high'], [100, 'high']] as const) {
    test(`${points} points is ${expected}`, () => assert.equal(level('crypto', {}, { ...DEFAULT_RULES, points: { ...DEFAULT_POINTS, money_bait: points } }), expected));
  }
  test('a repeat counts from 15 letters, or any length with a link or file', () => {
    const many = { channels: 3 };
    assert.deepEqual([level('a'.repeat(14), many), level('a'.repeat(15), many), level('😀'.repeat(7), many), level('', { ...many, attachments: ['x'], days: 60 })], ['none', 'medium', 'none', 'medium']);
  });
  test('two channels, three channels, and three copies in one', () =>
    assert.deepEqual([[2, 1], [2, 2], [2, 3], [1, 2], [1, 3], [3, 1], [50, 50]].map(([channels, copiesInChannel]) => score(input('see you all at seven', { channels, copiesInChannel })).score), [20, 20, 45, 0, 45, 45, 45]));
});

// Random but sensible messages, to check rules that must hold for all of them.
const WORDS = ['free', 'macbook', 'nitro', 'giving away', 'for free', 'selling', '$50 obo', 'crypto', '$500/week', 'text me', 'dm me', 'hurry', 'https://x.example/a', 'https://dlscord.com', 'bit.ly/x', 'f r e e', 'frее', 'pizza', 'free food', 'feel free', 'hello', 'church', 'at 7', 'badword', '🎉', '@everyone'];
const message = (random: Random): string => Array.from({ length: random.int(0, 8) }, () => random.pick(WORDS)).join(' ');
const context = (random: Random): Options => ({
  days: random.pick([0, 0.5, 1, 3, 7, 20, 30, 100, 180, 2000]), accountDays: random.pick([0, 10, 30, 999]), pings: random.int(0, 8), pingsEveryone: random.chance(0.2),
  channels: random.int(1, 5), copiesInChannel: random.int(1, 5), trusted: random.chance(0.3), attachments: random.chance(0.3) ? ['a.png'] : [],
});

describe('rules that hold for every message', () => {
  test('the level always matches the reasons and points given', () => manyTimes(3000, random => {
    const result = score(input(message(random), context(random)));
    const automatic = result.reasons.flatMap(reason => ('level' in reason ? [rank(reason.level)] : []));
    const byPoints = result.score >= 75 ? 3 : result.score >= 45 ? 2 : result.score >= 25 ? 1 : 0;
    assert.equal(rank(result.level), Math.max(byPoints, ...automatic, 0));
    assert.ok(Number.isInteger(result.score) && result.score >= 0);
    assert.equal(new Set(result.reasons.map(reason => reason.rule)).size, result.reasons.length, 'a reason is listed twice');
    for (const reason of result.reasons) assert.ok(RULE_LABELS[reason.rule]);
    if (result.level !== 'none') assert.ok(result.reasons.length, 'staff must always see why');
  }));
  test('posting in more places, or being newer, never lowers the score', () => manyTimes(3000, random => {
    const text = message(random), options = context(random), before = score(input(text, options)).score;
    assert.ok(score(input(text, { ...options, channels: options.channels! + 1 })).score >= before);
    assert.ok(score(input(text, { ...options, copiesInChannel: options.copiesInChannel! + 1 })).score >= before);
    assert.ok(score(input(text, { ...options, days: options.days! / 2 })).score >= before);
    assert.ok(score(input(text, { ...options, accountDays: 0 })).score >= before);
  }));
  test('a trusted role never raises the score, and never hides a fake link', () => manyTimes(2000, random => {
    const text = message(random), options = context(random);
    const [trusted, not] = [true, false].map(value => score(input(text, { ...options, trusted: value })));
    assert.ok(trusted.score <= not.score);
    if (/dlscord/.test(text)) assert.equal(trusted.level, 'high');
  }));
  test('more points for a rule never lowers a score, and 0 removes it', () => manyTimes(2000, random => {
    const text = message(random), options = context(random), rule = random.pick(Object.keys(DEFAULT_POINTS)) as PointRule;
    const at = (points: number) => score(input(text, options), { ...DEFAULT_RULES, points: { ...DEFAULT_POINTS, [rule]: points } });
    assert.ok(at(100).score >= at(DEFAULT_POINTS[rule]).score);
    assert.ok(!at(0).reasons.some(reason => reason.rule === rule));
  }));
  test('a harmful word sets at least its own level, for anyone', () => manyTimes(1500, random => {
    const wanted = random.pick(['low', 'medium', 'high'] as const);
    assert.ok(rank(level(`${message(random)} badword ${message(random)}`, context(random), { ...DEFAULT_RULES, harmful: [{ value: 'badword', level: wanted }] })) >= rank(wanted));
  }));
  test('a safe phrase never raises the score', () => manyTimes(1500, random => {
    const text = message(random), options = context(random);
    assert.ok(score(input(text, options), { ...DEFAULT_RULES, safePhrases: [random.pick(['crypto', 'free food', 'text me', 'church', 'selling', 'at 7'])] }).score <= score(input(text, options)).score);
  }));
  test('never changes what it is given, and never throws on odd text', () => manyTimes(1500, random => {
    const given = Object.freeze(input(random.text(100), context(random)));
    const rules = Object.freeze({ ...DEFAULT_RULES, harmful: [{ value: random.text(6) || 'x', level: 'low' as const }], safePhrases: [random.text(6) || 'x'] });
    assert.deepEqual(score(given, rules), score(given, rules));
  }));
});

describe('admin lists with awkward entries', () => {
  const harmful = (value: string, text: string) => level(text, {}, { ...DEFAULT_RULES, harmful: [{ value, level: 'high' }] });
  for (const [value, text, hit] of [
    ['a.b', 'axb', false], ['a.b', 'see a.b now', true], ['$$$', 'make $$$ now', true], ['(x)', 'a (x) b', true], ['[ab]', 'a', false], ['x|y', 'x', false], ['a+', 'aaa', false], ['\\d', '5', false], ['^', 'anything', false],
    ['🖕', 'you 🖕🏽', true], ['坏', '这很坏吗', true], ['ass', 'pass the class', false], ['ass', 'ass.', true], ['ass', '"ass"', true], ['ass', 'my_ass', true], ['ass', 'ass2', false], ['bad word', 'bad\n\nword', true], ['плохо', 'это плохо', true], ['плохо', 'неплохо', false],
  ] as const) test(`${JSON.stringify(value)} ${hit ? 'matches' : 'does not match'} ${JSON.stringify(text)}`, () => assert.equal(harmful(value, text), hit ? 'high' : 'none'));

  test('a safe phrase only hides itself, not a scam beside it', () => {
    const rules = { ...DEFAULT_RULES, safePhrases: ['free tickets to the retreat'] };
    assert.equal(level('free tickets to the retreat', { days: 1 }, rules), 'none');
    assert.notEqual(level('free tickets to the retreat, also free macbook text me', { days: 1 }, rules), 'none');
    assert.notEqual(level('free pizza! also free macbook, text me', { days: 1 }), 'none');
  });
  test('2,000 words and phrases are still quick', () => {
    const words = Array.from({ length: 1000 }, (_, i) => `word${i}`);
    const rules = { ...DEFAULT_RULES, harmful: words.map(value => ({ value, level: 'low' as const })), safePhrases: words.map(value => `safe ${value}`) };
    const started = performance.now();
    score(input('hello there '.repeat(330)), rules);
    assert.ok(performance.now() - started < 500, `${Math.round(performance.now() - started)} ms`);
  });
});

test('asking whether something is free to use is not a giveaway', () => {
  for (const text of ['is the piano free on Sunday?', 'is the camera free to use tonight', 'are you free to help with the laptop?', 'xbox night, come if you are free']) assert.equal(level(text), 'none', text);
});

describe('gaps found in review', () => {
  const longAgo = { days: 700 };
  for (const [text, options, expected] of [
    ['Free MacBooks, DM me your number', { days: 2 }, 'high'], ['3 iPhones for free, text me', { days: 2 }, 'high'], ['free gift cards and laptops, dm me', { days: 2 }, 'high'],
    ['I am offering my MacBook for free to a student in need, text me', { days: 2 }, 'high'], ['MacBook and PS5 for free this weekend, text me', { days: 2 }, 'high'], ['piano for free on Sunday, dm me', { days: 2 }, 'high'], ['camera for free Saturday, dm me', { days: 2 }, 'high'],
    ['Selling 2 concert tickets $80 each, text (949) 555-0100', { days: 3 }, 'medium'], ['Selling 2 concert tickets $80 each, text +1 (949)555.0100', { days: 3 }, 'medium'],
    ['Is anyone free Sunday to run the camera?', { days: 10 }, 'none'], ["I'm free Saturday, I can help move the piano", { days: 1 }, 'none'], ['who is free wednesday or thursday for camera practice', { days: 1 }, 'none'],
    ['call (or text) the office, room 555-0100', { days: 1 }, 'none'],
  ] as const) test(`${expected}: ${text}`, () => assert.equal(level(text, options), expected));

  test('emoji and mentions do not count towards the length of a repeat', () => {
    const three = { ...longAgo, copiesInChannel: 3 };
    for (const text of ['<:pray:1234567890123456789>', '<a:party_time:1234567890123456789> yes', '<@123456789012345678>', '<@!123456789012345678> hi', '<@&123456789012345678>', '<#123456789012345678>', '<:a:1234567890123456789><:b:1234567890123456789>']) assert.equal(level(text, three), 'none', text);
    assert.equal(level('<:pray:1234567890123456789> come and join my new server', three), 'medium');
  });
  test('an entry that starts or ends with a symbol matches when it touches a word there', () => {
    const harmful = (value: string, text: string) => level(text, {}, { ...DEFAULT_RULES, harmful: [{ value, level: 'high' }] });
    for (const [value, text] of [['😡', 'go away😡'], ['😡', '😡you'], ['$$$', 'make$$$now'], ['bad😡', 'so bad😡ok']]) assert.equal(harmful(value, text), 'high', text);
    assert.equal(harmful('bad😡', 'notbad😡'), 'none');
    assert.equal(harmful('😡bad', '😡badly'), 'none');
  });
  test('only pictures count as an image from a new member', () => {
    const post = (...attachments: string[]) => score(input('', { days: 1, attachments })).reasons.map(reason => reason.rule);
    for (const name of ['voice-message.ogg:9000', 'bulletin.pdf:1000', 'song.mp3:5', 'png:5', 'photo.png.zip:5']) assert.deepEqual(post(name), [], name);
    for (const name of ['photo.png:1000', 'IMG_1.JPG:5', 'a.jpeg:1', 'a.gif:1', 'a.webp:1', 'IMG.HEIC:1', 'SPOILER_x.png:3']) assert.deepEqual(post(name), ['new_member_image'], name);
    assert.deepEqual(post('bulletin.pdf:1', 'photo.png:1'), ['new_member_image']);
  });
});
