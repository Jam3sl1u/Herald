import { Client, Events, GatewayIntentBits, Options, Partials, type ClientOptions } from 'discord.js';
import type { Config } from './config.js';
import { SetupError, log } from './log.js';

export function createClient(overrides: Partial<ClientOptions> = {}) {
  return new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
    // Messages are not cached, so chat never sits in memory. Partials let edits and deletions through anyway.
    partials: [Partials.Message, Partials.Channel],
    makeCache: Options.cacheWithLimits({ ...Options.DefaultMakeCacheSettings, MessageManager: 0 }),
    allowedMentions: { parse: [] },
    ...overrides,
  });
}

export class Bot {
  constructor(readonly config: Config, readonly client: Client) {
    client.on(Events.Error, error => log.error('Discord connection', error));
  }

  /** Resolves once Herald is connected and has found its server. */
  async start() {
    const ready = new Promise<void>(resolve => this.client.once(Events.ClientReady, () => resolve()));
    await this.client.login(this.config.token);
    await ready;
    if (!this.client.guilds.cache.has(this.config.guildId)) throw new SetupError('Herald is not in the server set by DISCORD_GUILD_ID. Invite it first.');
    log.info('Herald is ready.');
  }

  async stop() {
    await this.client.destroy();
  }
}

/** Starts Herald and stops it cleanly on Ctrl+C or a service stop. */
export async function run(config: Config, overrides: Partial<ClientOptions> = {}) {
  const bot = new Bot(config, createClient(overrides));
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void bot.stop());
  try {
    await bot.start();
  } catch (error) {
    log.error('Herald could not start', error);
    process.exitCode = 1;
    await bot.stop();
  }
}
