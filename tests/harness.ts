import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { Bot, createClient } from '../src/bot.js';
import type { Config } from '../src/config.js';
import { Store } from '../src/store.js';
import { FakeDiscord, GUILD_ID, type Member } from './fake-discord.js';

/**
 * Starts Herald against a fake Discord. `prepare` runs first, to create roles and channels.
 * The test fails if Herald logs an error, unless `expectErrors` is set. `at` starts the clock at a fixed time.
 */
export async function startHerald<T extends object>(t: TestContext, prepare: (fake: FakeDiscord, store: Store) => T, { expectErrors = false, telegram = null as Config['telegram'], at = undefined as number | undefined } = {}) {
  const errors: string[] = [];
  t.mock.method(console, 'error', (...parts: unknown[]) => { errors.push(parts.join(' ')); });
  t.mock.method(console, 'log', () => undefined);
  const fake = await FakeDiscord.start();
  if (at !== undefined) fake.now = () => at;
  const folder = mkdtempSync(join(tmpdir(), 'herald-test-'));
  const dbPath = join(folder, 'herald.db');
  const open = (store: Store) => new Bot({ token: 'token', guildId: GUILD_ID, dbPath, telegram }, createClient(fake.options), store, () => fake.now());
  const store = new Store(dbPath);
  const world = {
    fake, store, errors, ...prepare(fake, store), bot: open(store),
    /** Stops Herald and starts it again on the same database. Replaces `world.bot` and `world.store`. */
    async restart(whileStopped = () => {}) {
      await world.bot.stop();
      whileStopped();
      world.store = new Store(dbPath);
      world.bot = open(world.store);
      await world.bot.start();
    },
  };
  fake.settle = () => world.bot.idle();
  t.after(async () => {
    await world.bot.stop();
    await fake.stop();
    rmSync(folder, { recursive: true });
    if (!expectErrors) assert.deepEqual(errors, [], 'Herald logged errors');
  });
  await world.bot.start();
  // The first round of jobs starts by itself. Let it finish before a test changes the clock.
  await world.bot.idle();
  return world;
}

/** The alert posts in a channel. */
export const alertsIn = (fake: FakeDiscord, staff: string) => fake.messagesIn(staff).filter(message => message.embeds.length);
/** Waits for Herald to finish everything it has started. */
export async function settled(fake: FakeDiscord, bot: Bot) {
  await fake.delivered();
  await bot.idle();
}

/** A ready-to-use server: two watched channels, a private staff channel, roles, and trial mode off. */
export function watchedServer(t: TestContext, { trial = false, expectErrors = false, telegram = null as Config['telegram'], at = undefined as number | undefined, prepare = (_: FakeDiscord, __: Store) => {} } = {}) {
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
  }, { expectErrors, telegram, at });
}

/** Posts a message and returns the alert it makes. */
export async function flag({ fake, bot, staff }: { fake: FakeDiscord; bot: Bot; staff: string }, author: Member, channelId: string, text: string) {
  const messageId = fake.post(author, channelId, text);
  await settled(fake, bot);
  return { messageId, post: alertsIn(fake, staff).at(-1) };
}
