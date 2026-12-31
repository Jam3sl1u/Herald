import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../src/config.js';

const env = { DISCORD_BOT_TOKEN: 'bot-token', DISCORD_GUILD_ID: '800000000000000001', HERALD_DB_PATH: './herald.db' };

test('reads required settings and leaves Telegram off', () => {
  assert.deepEqual(loadConfig(env), { token: 'bot-token', guildId: '800000000000000001', dbPath: './herald.db', telegram: null });
});

test('reads both Telegram settings', () => {
  assert.deepEqual(loadConfig({ ...env, TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: '-100123' }).telegram, { token: 't', chatId: '-100123' });
});

for (const name of Object.keys(env)) {
  for (const value of [undefined, '', '   ']) {
    test(`names ${name} when it is ${JSON.stringify(value)}`, () => {
      assert.throws(() => loadConfig({ ...env, [name]: value }), new RegExp(`Missing environment variable: ${name}`));
    });
  }
}

test('rejects only one Telegram setting', () => {
  assert.throws(() => loadConfig({ ...env, TELEGRAM_BOT_TOKEN: 'secret-value' }), /TELEGRAM_CHAT_ID/);
  assert.throws(() => loadConfig({ ...env, TELEGRAM_CHAT_ID: '1' }), /TELEGRAM_BOT_TOKEN/);
});

test('rejects a server ID that is not a Discord ID, without repeating it', () => {
  assert.throws(() => loadConfig({ ...env, DISCORD_GUILD_ID: 'My Server' }), (error: Error) => /DISCORD_GUILD_ID/.test(error.message) && !error.message.includes('My Server'));
});
