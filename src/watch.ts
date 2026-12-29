import { ChannelType, type Guild, type GuildMember, type Message } from 'discord.js';
import type { Alerts } from './alerts.js';
import { messagesSince } from './catch-up.js';
import { fingerprint } from './clean.js';
import { log } from './log.js';
import { REPEAT_WINDOW_MS, RepeatTracker } from './repeats.js';
import { isHigher, score } from './score.js';
import type { Alert, Store } from './store.js';

/** A message's text and files, including anything it forwards. */
function read(message: Message) {
  const sources = [message, ...message.messageSnapshots.values()];
  // A forum post's first message has the same ID as its thread. People read the title too.
  const title = message.channel.isThread() && message.id === message.channelId ? message.channel.name : '';
  const text = [title, ...sources.map(source => source.content)].filter(Boolean).join('\n');
  const files = sources.flatMap(source => [...source.attachments.values()]);
  return {
    text, files: files.map(file => file.name),
    /** What staff see. */
    shown: [text, ...files.map(file => `[file: ${file.name}]`)].filter(Boolean).join('\n'),
    print: fingerprint(text, files.map(file => `${file.name}:${file.size}`)),
  };
}
type Content = ReturnType<typeof read>;
const KEEP_TRYING_MS = 60 * 60_000;

/** Checks messages in watched channels, in the order they arrive, and turns risky ones into alerts. */
export class Watcher {
  private readonly repeats = new RepeatTracker();
  private queue: Promise<unknown> = Promise.resolve();
  /** The missed time that isn't fully checked yet. */
  private gap: { since: number; giveUpAt: number; reading: boolean } | null = null;

  constructor(private readonly store: Store, private readonly alerts: Alerts, private readonly guildId: string, private readonly now: () => number) {}

  /** True until every message from before the last connection has been checked. */
  get catchingUp() { return this.gap !== null; }
  idle() { return this.queue; }

  /** Puts a message in line. One at a time, so two copies arriving together can't make two alerts. */
  add(message: Message, edited = false) { this.enqueue(() => this.check(message, edited)); }

  /** Checks everything posted since a time. New messages wait in line behind it. */
  catchUp(guild: Guild, since: number) {
    this.gap = { since, giveUpAt: this.now() + KEEP_TRYING_MS, reading: false };
    this.retryGap(guild);
  }

  /** Reads the missed time again when part of it couldn't be read. */
  retryGap(guild: Guild) {
    const { gap } = this;
    if (!gap || gap.reading) return;
    gap.reading = true;
    this.enqueue(async () => {
      try {
        const { messages, complete } = await messagesSince(guild, this.store.watched(), gap.since - REPEAT_WINDOW_MS);
        for (const message of messages) await this.checkMissed(guild, message, gap.since).catch(error => log.error('Checking a missed message', error));
        const givingUp = !complete && this.now() >= gap.giveUpAt;
        if (givingUp) log.info('Some missed messages still can\'t be read after an hour, so Herald stopped trying.');
        // Another gap may have started meanwhile.
        if ((complete || givingUp) && this.gap === gap) this.gap = null;
      } finally {
        gap.reading = false;
      }
    });
  }

  private async checkMissed(guild: Guild, message: Message, since: number) {
    if (!this.watches(message)) return;
    // Ones from the 10 minutes before were checked already. They only count towards repeats.
    if (message.createdTimestamp < since) return void this.remember(message, read(message).print);
    // Fetched messages don't say when their author joined. People who left stay unknown.
    await guild.members.fetch(message.author.id).catch(() => null);
    this.check(message, false);
  }

  /** Notes messages that were deleted. In the same line, so a deletion can't overtake its message. */
  removed(messageIds: string[]) {
    this.enqueue(() => {
      for (const id of messageIds) this.repeats.removed(id, this.now());
      const changed = new Set(messageIds.map(id => this.store.markRemoved(id, this.now())));
      for (const id of changed) if (id !== null) void this.alerts.sync(id);
    });
  }

  /** Notes that a channel or thread was deleted, with everything in it. */
  channelRemoved(channelId: string) { this.enqueue(() => this.removed([...new Set([...this.store.messagesIn(channelId), ...this.repeats.messagesIn(channelId)])])); }

  /** Records a message that staff picked themselves. Returns null if it already has an alert. */
  flagByHand(message: Message, member: GuildMember | null, by: string): Alert | null {
    const content = read(message);
    const { copy, result } = this.judge(message, member, content);
    return this.save(message, member, content, { ...result, level: 'medium' }, [copy], by);
  }

  private enqueue(task: () => unknown) {
    this.queue = this.queue.then(task).catch(error => log.error('Checking a message', error));
  }

  private watches(message: Message) {
    const channel = message.channel as Message['channel'] | null;
    // The thread may have been deleted since.
    if (!channel) return false;
    if (message.guildId !== this.guildId || message.author.bot || message.webhookId || message.system) return false;
    if (channel.type === ChannelType.PrivateThread) return false;
    const places = [channel.id, ...(channel.isThread() && channel.parentId ? [channel.parentId] : [])];
    const watched = this.store.watched();
    return places.some(id => watched.includes(id)) && !places.includes(this.store.get('staffChannelId') ?? '');
  }

  private check(message: Message, edited: boolean) {
    // Discord also sends updates when a link preview loads or a message is pinned, even long after an edit.
    if (edited && this.now() - (message.editedTimestamp ?? 0) > REPEAT_WINDOW_MS) return;
    if (!this.watches(message)) return;
    const content = read(message);
    if (!content.shown) return;
    const own = this.store.alertForMessage(message.id);
    const { copies, result } = this.judge(message, message.member, content);
    if (own?.fingerprint === content.print) return;

    if (own) {
      const worse = isHigher(result.level, own.level);
      this.store.markEdited(own.id, worse ? content.shown : undefined);
      if (worse && result.level !== 'none') this.store.raise(own.id, { ...result, level: result.level }, this.now());
      return void this.alerts.sync(own.id);
    }
    const earlier = this.store.recentAlert(message.author.id, content.print, message.createdTimestamp - REPEAT_WINDOW_MS);
    if (earlier) {
      this.store.addCopies(earlier.id, copies);
      if (result.level !== 'none') this.store.raise(earlier.id, { ...result, level: result.level }, this.now());
      return void this.alerts.sync(earlier.id);
    }
    if (result.level === 'none') return;
    const alert = this.save(message, message.member, content, { ...result, level: result.level }, copies);
    if (alert) void this.alerts.sync(alert.id);
  }

  private remember(message: Message, print: string) {
    const copy = { messageId: message.id, channelId: message.channelId, at: message.createdTimestamp };
    return { copy, ...this.repeats.record(message.author.id, print, copy) };
  }

  /** Scores a message, counting the other copies its author posted in the last 10 minutes. */
  private judge(message: Message, member: GuildMember | null, { text, files, print }: Content) {
    const { author, createdTimestamp: at } = message;
    const { copy, copies, channels, copiesInChannel } = this.remember(message, print);
    const result = score({
      text, at, channels, copiesInChannel,
      attachments: files,
      joinedAt: member?.joinedTimestamp ?? null,
      accountCreatedAt: author.createdTimestamp,
      pings: message.mentions.users.size + message.mentions.roles.size,
      pingsEveryone: /@(?:everyone|here)\b/.test(text),
      trusted: this.store.get('trustedRoles').some(id => member?.roles.cache.has(id)),
    }, this.store.rules());
    return { copy, copies, result };
  }

  private save({ author }: Message, member: GuildMember | null, content: Content, result: Pick<Alert, 'level' | 'score' | 'reasons'>, copies: Parameters<Store['createAlert']>[1], flaggedBy?: string) {
    return this.store.createAlert({
      authorId: author.id, authorName: author.username, joinedAt: member?.joinedTimestamp ?? null, createdAt: this.now(),
      content: content.shown, fingerprint: content.print, flaggedBy, level: result.level, score: result.score, reasons: result.reasons,
    }, copies);
  }
}
