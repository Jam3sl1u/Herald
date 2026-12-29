import {
  Client, Events, GatewayDispatchEvents, GatewayIntentBits, MessageFlags, Options, Partials, type ClientOptions, type GatewayMessageDeleteBulkDispatchData, type GatewayMessageDeleteDispatchData,
  type GatewayThreadDeleteDispatchData, type Interaction,
} from 'discord.js';
import { Actions } from './actions.js';
import { Alerts } from './alerts.js';
import { COMMANDS, Commands } from './commands.js';
import type { Config } from './config.js';
import { Jobs } from './jobs.js';
import { SetupError, log } from './log.js';
import { Store } from './store.js';
import { postSummary } from './summary.js';
import { Telegram } from './telegram.js';
import { Watcher } from './watch.js';

const OVERLAP_MS = 2 * 60_000;
const LONGEST_GAP_MS = 24 * 60 * 60_000;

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
  private readonly commands: Commands;
  private readonly alerts: Alerts;
  private readonly watcher: Watcher;
  private readonly actions: Actions;
  private readonly jobs: Jobs;
  private readonly handling = new Set<Promise<void>>();
  private stopping?: Promise<void>;
  connected = false;

  /** `now` lets tests move the clock. */
  constructor(readonly config: Config, readonly client: Client, readonly store: Store, private readonly now = Date.now) {
    this.alerts = new Alerts(client, store, config.guildId, config.telegram && new Telegram(config.telegram), now);
    this.watcher = new Watcher(store, this.alerts, config.guildId, now);
    this.actions = new Actions(client, store, this.alerts, this.watcher, now);
    this.jobs = new Jobs({
      // First, so jobs that wait for Discord can't delay it.
      '30-day cleanup': () => this.alerts.expireOld(),
      'catching up': () => { if (this.guild) this.watcher.retryGap(this.guild); },
      'saving the time': () => this.saveTime(),
      'posting alerts': () => this.alerts.retry(),
      'backup pings': () => this.alerts.backupPings(),
      'sending to Telegram': () => this.alerts.sendTelegrams(),
      'daily summary': () => this.upToDate && postSummary(store, this.alerts, config.guildId, now()),
    });
    this.commands = new Commands(store, config.telegram !== null, now);
    client.on(Events.Error, error => log.error('Discord connection', error));
    client.on(Events.ShardReady, () => this.connect());
    client.on(Events.GuildAvailable, () => this.connect());
    client.on(Events.GuildUnavailable, () => { this.connected = this.guild !== undefined && this.connected; });
    client.on(Events.ShardResume, () => { this.connected = this.guild !== undefined; });
    client.on(Events.ShardReconnecting, () => { this.connected = false; });
    client.on(Events.ShardDisconnect, () => { this.connected = false; });
    client.on(Events.MessageCreate, message => this.watcher.add(message));
    client.on(Events.MessageUpdate, (_, message) => { if (!message.partial) this.watcher.add(message, true); });
    client.on(Events.InteractionCreate, interaction => {
      const work = this.interact(interaction).finally(() => this.handling.delete(work));
      this.handling.add(work);
    });
    // Straight from Discord, because discord.js skips these for archived threads it no longer remembers.
    client.ws.on(GatewayDispatchEvents.MessageDelete, (message: GatewayMessageDeleteDispatchData) => this.watcher.removed([message.id]));
    client.ws.on(GatewayDispatchEvents.MessageDeleteBulk, (messages: GatewayMessageDeleteBulkDispatchData) => this.watcher.removed(messages.ids));
    client.ws.on(GatewayDispatchEvents.ThreadDelete, (thread: GatewayThreadDeleteDispatchData) => this.watcher.channelRemoved(thread.id));
    client.on(Events.ChannelDelete, channel => {
      store.unwatch([channel.id]);
      this.watcher.channelRemoved(channel.id);
    });
  }

  /** Resolves once Herald is connected, has found its server and has registered its commands. */
  async start() {
    this.store.closeUnfinishedWarnings();
    // Before signing in, so old text goes even when that fails. The posts are updated after it.
    if (this.alerts.clearOld()) this.store.set('lastCleanup', 0);
    if (this.store.get('trial') && !this.store.get('trialSince')) this.store.set('trialSince', this.now());
    const ready = new Promise<void>(resolve => this.client.once(Events.ClientReady, () => resolve()));
    await this.client.login(this.config.token);
    await ready;
    const guild = this.client.guilds.cache.get(this.config.guildId);
    if (!guild) throw new SetupError('Herald is not in the server set by DISCORD_GUILD_ID. Invite it first.');
    await guild.commands.set(COMMANDS);
    if (this.stopping) return;
    this.jobs.start();
    void this.tick();
    log.info('Herald is ready.');
  }

  /** The server, unless Discord has an outage and it isn't available. */
  private get guild() {
    const guild = this.client.guilds.cache.get(this.config.guildId);
    return guild?.available ? guild : undefined;
  }

  /** A new session has no memory of the old one, so check what was posted in between. The first launch has nothing to catch up on. */
  private connect() {
    if (this.connected || !this.guild) return;
    this.connected = true;
    const lastSeen = this.store.get('lastSeenAt');
    if (lastSeen !== null) this.watcher.catchUp(this.guild, Math.max(lastSeen - OVERLAP_MS, this.now() - LONGEST_GAP_MS));
  }

  /** True when Herald is connected and has checked everything it missed. */
  private get upToDate() { return this.connected && !this.watcher.catchingUp; }

  /** Saves the time only when nothing before it is still unchecked. */
  private saveTime() {
    if (this.upToDate) this.store.set('lastSeenAt', this.now());
  }

  /** Runs the once-a-minute work now. */
  tick() { return this.jobs.run(); }

  /** Resolves once Herald has finished everything it started. */
  async idle() {
    await Promise.all(this.handling);
    await this.jobs.idle();
    await this.watcher.idle();
    await this.alerts.idle();
  }

  /** Finishes work in progress, for up to 5 seconds, then disconnects. */
  stop() {
    return this.stopping ??= (async () => {
      this.jobs.stop();
      await upTo5Seconds(this.idle());
      this.saveTime();
      // A silent connection never confirms that it closed.
      await upTo5Seconds(this.client.destroy());
      this.store.close();
    })();
  }

  private async interact(interaction: Interaction) {
    if (interaction.guildId !== this.config.guildId || !interaction.inCachedGuild()) return;
    try {
      if (interaction.isChatInputCommand()) await this.commands.command(interaction);
      else if (interaction.isMessageContextMenuCommand()) await this.actions.menu(interaction);
      else if (interaction.isButton()) await this.actions.button(interaction);
      else if (interaction.isAnySelectMenu()) await this.commands.menu(interaction);
    } catch (error) {
      log.error('Handling a command or button', error);
      if (!interaction.isRepliable()) return;
      const content = 'Something went wrong. Please try again, and check `/herald status` if it keeps happening.';
      const waiting = interaction.deferred && !interaction.replied && !interaction.isMessageComponent();
      const answer = waiting ? interaction.editReply({ content })
        : interaction.deferred || interaction.replied ? interaction.followUp({ content, flags: MessageFlags.Ephemeral })
        : interaction.reply({ content, flags: MessageFlags.Ephemeral });
      await answer.catch(() => undefined);
    }
  }
}

async function upTo5Seconds(work: Promise<unknown>) {
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([work, new Promise(resolve => { timer = setTimeout(resolve, 5_000); })]).finally(() => clearTimeout(timer));
}

/** Starts Herald, and ends the program on Ctrl+C, a service stop or a problem it can't get past. */
export async function run(config: Config, overrides: Partial<ClientOptions> = {}) {
  let bot: Bot | undefined, ending = false;
  /** Exits outright, because discord.js would otherwise keep trying to reconnect. Only the first reason counts. */
  const end = async (problem?: { what: string; error: unknown }) => {
    if (ending) return;
    ending = true;
    if (problem) log.error(problem.what, problem.error);
    await bot?.stop().catch(error => log.error('Stopping', error));
    process.exit(problem ? 1 : 0);
  };
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => void end());
  try {
    bot = new Bot(config, createClient(overrides), new Store(config.dbPath));
    // Discord won't take Herald back after this.
    bot.client.once(Events.ShardDisconnect, ({ code }) => void end({
      what: 'Discord ended the connection',
      error: code === 4014 ? new SetupError('Turn on Message Content Intent for the bot in the Discord Developer Portal.') : { code },
    }));
    await bot.start();
  } catch (error) {
    await end({ what: 'Herald could not start', error });
  }
}
