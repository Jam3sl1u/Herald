import { Client, Events, GatewayIntentBits, MessageFlags, Options, Partials, type ClientOptions, type Interaction } from 'discord.js';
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
      'saving the time': () => this.saveTime(),
      'posting alerts': () => this.alerts.retry(),
      'backup pings': () => this.alerts.backupPings(),
      'sending to Telegram': () => this.alerts.sendTelegrams(),
      'daily summary': () => this.upToDate && postSummary(store, this.alerts, config.guildId, now()),
      '30-day cleanup': () => this.alerts.expireOld(),
    });
    this.commands = new Commands(store, config.telegram !== null, now);
    client.on(Events.Error, error => log.error('Discord connection', error));
    client.on(Events.ShardReady, () => this.connect());
    client.on(Events.ShardResume, () => { this.connected = true; });
    client.on(Events.ShardReconnecting, () => { this.connected = false; });
    client.on(Events.ShardDisconnect, () => { this.connected = false; });
    client.on(Events.MessageCreate, message => this.watcher.add(message));
    client.on(Events.MessageUpdate, (_, message) => { if (!message.partial) this.watcher.add(message, true); });
    client.on(Events.InteractionCreate, interaction => {
      const work = this.interact(interaction).finally(() => this.handling.delete(work));
      this.handling.add(work);
    });
    client.on(Events.MessageDelete, message => this.watcher.removed([message.id]));
    client.on(Events.MessageBulkDelete, messages => this.watcher.removed([...messages.keys()]));
    client.on(Events.ThreadDelete, thread => this.watcher.removed(store.messagesIn(thread.id)));
    client.on(Events.ChannelDelete, channel => {
      store.unwatch([channel.id]);
      this.watcher.removed(store.messagesIn(channel.id));
    });
  }

  /** Resolves once Herald is connected, has found its server and has registered its commands. */
  async start() {
    this.store.closeUnfinishedWarnings();
    if (this.store.get('trial') && !this.store.get('trialSince')) this.store.set('trialSince', this.now());
    const ready = new Promise<void>(resolve => this.client.once(Events.ClientReady, () => resolve()));
    await this.client.login(this.config.token);
    await ready;
    const guild = this.client.guilds.cache.get(this.config.guildId);
    if (!guild) throw new SetupError('Herald is not in the server set by DISCORD_GUILD_ID. Invite it first.');
    await guild.commands.set(COMMANDS);
    this.jobs.start();
    void this.tick();
    log.info('Herald is ready.');
  }

  /** A new session has no memory of the old one, so check what was posted in between. The first launch has nothing to catch up on. */
  private connect() {
    this.connected = true;
    const guild = this.client.guilds.cache.get(this.config.guildId);
    const lastSeen = this.store.get('lastSeenAt');
    if (guild && lastSeen !== null) this.watcher.catchUp(guild, Math.max(lastSeen - OVERLAP_MS, this.now() - LONGEST_GAP_MS));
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
      await Promise.race([this.idle(), new Promise(resolve => setTimeout(resolve, 5_000).unref())]);
      this.saveTime();
      await this.client.destroy();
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

/** Starts Herald and stops it cleanly on Ctrl+C or a service stop. */
export async function run(config: Config, overrides: Partial<ClientOptions> = {}) {
  let bot: Bot | undefined;
  // Exits outright, because discord.js would otherwise keep trying to reconnect during an outage.
  const end = () => void bot?.stop().catch(error => log.error('Stopping', error)).finally(() => process.exit());
  try {
    bot = new Bot(config, createClient(overrides), new Store(config.dbPath));
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, end);
    // Discord won't take Herald back after this, so stop and let the service report it.
    bot.client.once(Events.ShardDisconnect, ({ code }) => {
      log.error('Discord ended the connection', code === 4014 ? new SetupError('Turn on Message Content Intent for the bot in the Discord Developer Portal.') : { code });
      process.exitCode = 1;
      end();
    });
    await bot.start();
  } catch (error) {
    log.error('Herald could not start', error);
    process.exitCode = 1;
    end();
  }
}
