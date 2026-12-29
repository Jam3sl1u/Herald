import { ChannelType, type Message } from 'discord.js';
import type { Alerts } from './alerts.js';
import { fingerprint } from './clean.js';
import { log } from './log.js';
import { RepeatTracker } from './repeats.js';
import { score } from './score.js';
import type { Store } from './store.js';

/** Checks messages in watched channels, in the order they arrive, and turns risky ones into alerts. */
export class Watcher {
  private readonly repeats = new RepeatTracker();
  private queue = Promise.resolve();

  constructor(private readonly store: Store, private readonly alerts: Alerts, private readonly guildId: string, private readonly now: () => number) {}

  idle() { return this.queue; }

  /** Puts a message in line. */
  add(message: Message) {
    this.queue = this.queue.then(() => this.check(message)).catch(error => log.error('Checking a message', error));
  }

  private watches(message: Message) {
    const { channel } = message;
    if (message.guildId !== this.guildId || message.author.bot || message.webhookId || message.system) return false;
    if (channel.type === ChannelType.PrivateThread) return false;
    const places = [channel.id, ...(channel.isThread() && channel.parentId ? [channel.parentId] : [])];
    const watched = this.store.watched();
    return places.some(id => watched.includes(id)) && !places.includes(this.store.get('staffChannelId') ?? '');
  }

  private check(message: Message) {
    if (!this.watches(message)) return;
    const sources = [message, ...message.messageSnapshots.values()];
    // A forum post's first message has the same ID as its thread. People read the title too.
    const title = message.channel.isThread() && message.id === message.channelId ? message.channel.name : '';
    const text = [title, ...sources.map(source => source.content)].filter(Boolean).join('\n');
    const files = sources.flatMap(source => [...source.attachments.values()]);
    if (!text && !files.length) return;

    const { author, member } = message;
    const at = message.createdTimestamp;
    const print = fingerprint(text, files.map(file => `${file.name}:${file.size}`));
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
    if (result.level === 'none') return;

    const alert = this.store.createAlert({
      authorId: author.id, authorName: author.username, fingerprint: print, joinedAt: member?.joinedTimestamp ?? null, createdAt: this.now(),
      content: [text, ...files.map(file => `[file: ${file.name}]`)].filter(Boolean).join('\n'),
      level: result.level, score: result.score, reasons: result.reasons,
    }, copies);
    if (alert) void this.alerts.sync(alert.id);
  }
}
