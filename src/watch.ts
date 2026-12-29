import { ChannelType, type Message } from 'discord.js';
import type { Alerts } from './alerts.js';
import { fingerprint } from './clean.js';
import { log } from './log.js';
import { REPEAT_WINDOW_MS, RepeatTracker } from './repeats.js';
import { isHigher, score } from './score.js';
import type { Store } from './store.js';

/** Checks messages in watched channels, in the order they arrive, and turns risky ones into alerts. */
export class Watcher {
  private readonly repeats = new RepeatTracker();
  private queue = Promise.resolve();

  constructor(private readonly store: Store, private readonly alerts: Alerts, private readonly guildId: string, private readonly now: () => number) {}

  idle() { return this.queue; }

  /** Puts a message in line. One at a time, so two copies arriving together can't make two alerts. */
  add(message: Message, edited = false) {
    this.queue = this.queue.then(() => this.check(message, edited)).catch(error => log.error('Checking a message', error));
  }

  private watches(message: Message) {
    const { channel } = message;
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
    const sources = [message, ...message.messageSnapshots.values()];
    // A forum post's first message has the same ID as its thread. People read the title too.
    const title = message.channel.isThread() && message.id === message.channelId ? message.channel.name : '';
    const text = [title, ...sources.map(source => source.content)].filter(Boolean).join('\n');
    const files = sources.flatMap(source => [...source.attachments.values()]);
    if (!text && !files.length) return;

    const shown = [text, ...files.map(file => `[file: ${file.name}]`)].filter(Boolean).join('\n');
    const { author, member } = message;
    const at = message.createdTimestamp;
    const print = fingerprint(text, files.map(file => `${file.name}:${file.size}`));
    const own = this.store.alertForMessage(message.id);
    if (own?.fingerprint === print) return;
    const { copies, channels, copiesInChannel } = this.repeats.record(author.id, print, { messageId: message.id, channelId: message.channelId, at });
    const result = score({
      text, at, channels, copiesInChannel,
      attachments: files.map(file => file.name),
      joinedAt: member?.joinedTimestamp ?? null,
      accountCreatedAt: author.createdTimestamp,
      pings: message.mentions.users.size + message.mentions.roles.size,
      pingsEveryone: /@(?:everyone|here)\b/.test(text),
      trusted: this.store.get('trustedRoles').some(id => member?.roles.cache.has(id)),
    }, this.store.rules());
    if (own) {
      const worse = isHigher(result.level, own.level);
      this.store.markEdited(own.id, worse ? shown : undefined);
      if (worse && result.level !== 'none') this.store.raise(own.id, { ...result, level: result.level }, this.now());
      return void this.alerts.sync(own.id);
    }

    const earlier = this.store.recentAlert(author.id, print, at - REPEAT_WINDOW_MS);
    if (earlier) {
      this.store.addCopies(earlier.id, copies);
      if (result.level !== 'none') this.store.raise(earlier.id, { ...result, level: result.level }, this.now());
      return void this.alerts.sync(earlier.id);
    }
    if (result.level === 'none') return;

    const alert = this.store.createAlert({
      authorId: author.id, authorName: author.username, fingerprint: print, joinedAt: member?.joinedTimestamp ?? null, createdAt: this.now(),
      content: shown, level: result.level, score: result.score, reasons: result.reasons,
    }, copies);
    if (alert) void this.alerts.sync(alert.id);
  }
}
