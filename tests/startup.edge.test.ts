import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { loadConfig } from '../src/config.js';
import { SetupError, describeError } from '../src/log.js';
import { manyTimes } from './random.js';

const GOOD = { DISCORD_BOT_TOKEN: 'token', DISCORD_GUILD_ID: '123456789012345678', HERALD_DB_PATH: 'x.db' };

describe('describeError', () => {
  const SECRET = '8123456789:AAH-secret_part';
  test('never repeats a secret, wherever an error hides it', () => {
    const cause = new Error(SECRET);
    const hiding: unknown[] = [
      new Error(SECRET), new Error('x', { cause }), new AggregateError([cause], SECRET), Object.assign(new Error('x'), { code: SECRET, status: SECRET, url: SECRET }),
      { message: SECRET, toString: () => SECRET }, SECRET, [SECRET], new URL(`https://api.telegram.org/bot${SECRET}/x`), Object.assign(new Error(SECRET), { name: SECRET, stack: SECRET }),
    ];
    for (const error of hiding) assert.ok(!describeError(error).includes('secret'), describeError(error));
  });
  test('copes with odd values', () => {
    const circular: any = { code: 5 };
    circular.self = circular;
    assert.equal(describeError(circular), 'code 5');
    for (const value of [0, '', false, Symbol('x'), 10n, () => 1, [], Object.create(null), new Map()]) assert.equal(describeError(value), 'unknown error');
  });
  test('only lets short, code-like text through', () => manyTimes(500, random => {
    const code = random.text(80);
    const shown = describeError({ code });
    assert.ok(shown === 'unknown error' || /^code [A-Z][A-Za-z0-9_]{2,40}$/.test(shown), JSON.stringify(shown));
  }));
});

describe('loadConfig', () => {
  test('either returns complete settings or says which one is wrong, and never shows a value', () => manyTimes(500, random => {
    const names = ['DISCORD_BOT_TOKEN', 'DISCORD_GUILD_ID', 'HERALD_DB_PATH', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'];
    const env: NodeJS.ProcessEnv = { ...GOOD };
    for (const name of names) if (random.chance(0.3)) env[name] = random.pick([undefined, '', ' ', 'zz-secret-zz', '123', '-100123']);
    try {
      const config = loadConfig(env);
      assert.ok(config.token.trim() && config.dbPath.trim() && /^\d{17,20}$/.test(config.guildId));
      assert.ok(config.telegram === null || (config.telegram.token && config.telegram.chatId));
    } catch (error) {
      assert.ok(error instanceof SetupError, String(error));
      assert.ok(names.some(name => (error as Error).message.includes(name)));
      assert.ok(!(error as Error).message.includes('secret'));
    }
  }));
  for (const [id, fine] of [['1234567890123456', false], ['12345678901234567', true], ['12345678901234567890', true], ['123456789012345678901', false], ['１２３４５６７８９０１２３４５６７８', false], ['123456789012345678; DROP', false], ['-12345678901234567', false]] as const) {
    test(`${fine ? 'accepts' : 'rejects'} the server ID ${id}`, () => {
      const load = () => loadConfig({ ...GOOD, DISCORD_GUILD_ID: id });
      if (fine) assert.equal(load().guildId, id); else assert.throws(load, SetupError);
    });
  }
  test('does not change the environment it reads', () => {
    const env = Object.freeze({ ...GOOD });
    loadConfig(env);
    assert.deepEqual(env, GOOD);
  });
});
