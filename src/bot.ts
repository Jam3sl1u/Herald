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

  /** Disconnects. Waits up to 5 seconds, because a silent connection never answers. */
  async stop() {
    await Promise.race([this.client.destroy(), new Promise(resolve => setTimeout(resolve, 5_000))]);
  }
}

/** Starts Herald, and ends the program on Ctrl+C, a service stop or a problem it can't get past. */
export async function run(config: Config, overrides: Partial<ClientOptions> = {}) {
  let ending = false;
  /** Exits outright, because discord.js would otherwise keep trying to reconnect. Only the first reason counts. */
  const end = async (problem?: { what: string; error: unknown }) => {
    if (ending) return;
    ending = true;
    if (problem) log.error(problem.what, problem.error);
    await bot.stop().catch(error => log.error('Stopping', error));
    process.exit(problem ? 1 : 0);
  };
  const bot = new Bot(config, createClient(overrides));
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => void end());
  // Discord won't take Herald back after this.
  bot.client.once(Events.ShardDisconnect, ({ code }) => void end({
    what: 'Discord ended the connection',
    error: code === 4014 ? new SetupError('Turn on Message Content Intent for the bot in the Discord Developer Portal.') : { code },
  }));
  await bot.start().catch(error => end({ what: 'Herald could not start', error }));
}
