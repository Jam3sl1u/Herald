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
  const bot = new Bot({ token: 'token', guildId: GUILD_ID, dbPath: ':memory:', telegram: null }, createClient(fake.options), store, () => fake.now());
  t.after(async () => {
    await bot.stop();
    await fake.stop();
    if (!expectErrors) assert.deepEqual(errors, [], 'Herald logged errors');
  });
  await bot.start();
  return { fake, store, bot, errors, ...world };
}

/** The alert posts in a channel. */
export const alertsIn = (fake: FakeDiscord, staff: string) => fake.messagesIn(staff).filter(message => message.embeds.length);
/** Waits for Herald to finish everything it has started. */
export async function settled(fake: FakeDiscord, bot: Bot) {
  await fake.delivered();
  await bot.idle();
}

/** A ready-to-use server: two watched channels, a private staff channel, roles, and trial mode off. */
export function watchedServer(t: TestContext, { trial = false, expectErrors = false, prepare = (_: FakeDiscord, __: Store) => {} } = {}) {
  return startHerald(t, (fake, store) => {
    const staffRole = fake.role('Staff');
    const mediaRole = fake.role('Media');
    const world = {
      staffRole, mediaRole,
      sam: fake.member('Sam', { days: 60 }), helper: fake.member('Helper', { roles: [staffRole] }),
      rides: fake.channel('rides'), drivers: fake.channel('drivers'), unwatched: fake.channel('random'), staff: fake.channel('staff'),
    };
    store.set('staffChannelId', world.staff);
    store.set('staffRoles', [staffRole]);
    store.set('mediaRoles', [mediaRole]);
    store.set('trial', trial);
    store.watch([world.rides, world.drivers]);
    prepare(fake, store);
    return world;
  }, { expectErrors });
}
