import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { Bot, createClient } from '../src/bot.js';
import { Store } from '../src/store.js';
import { FakeDiscord, GUILD_ID } from './fake-discord.js';

/**
 * Starts Herald against a fake Discord. `prepare` runs first, to create roles and channels.
 * The test fails if Herald logs an error, unless `expectErrors` is set.
 */
export async function startHerald<T>(t: TestContext, prepare: (fake: FakeDiscord, store: Store) => T, { expectErrors = false } = {}) {
  const errors: string[] = [];
  t.mock.method(console, 'error', (...parts: unknown[]) => { errors.push(parts.join(' ')); });
  t.mock.method(console, 'log', () => undefined);
  const fake = await FakeDiscord.start();
  const store = new Store(':memory:');
  const world = prepare(fake, store);
  const bot = new Bot({ token: 'token', guildId: GUILD_ID, dbPath: ':memory:', telegram: null }, createClient(fake.options), store);
  t.after(async () => {
    await bot.stop();
    await fake.stop();
    if (!expectErrors) assert.deepEqual(errors, [], 'Herald logged errors');
  });
  await bot.start();
  return { fake, store, bot, errors, ...world };
}
