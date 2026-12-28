import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, escapeMarkdown, messageLink, type Client, type MessageCreateOptions } from 'discord.js';
import { SetupError, log } from './log.js';
import { RULE_LABELS } from './rules.js';
import type { Level } from './score.js';
import type { Alert, Store } from './store.js';
import { plural } from './text.js';

const LOOK: Record<Level, { icon: string; color: number }> = { high: { icon: '🔴', color: 0xd93025 }, medium: { icon: '🟠', color: 0xf29900 }, low: { icon: '🟡', color: 0xfdd663 } };
const DAY = 86_400_000;
const SHOWN_TEXT = 2000;

/** "1 yr 11 mo", rounded down. */
export function timeInServer(joinedAt: number, at: number): string {
  const days = Math.floor((at - joinedAt) / DAY);
  if (days < 1) return 'less than a day';
  if (days < 30) return plural(days, 'day');
  const years = Math.floor(days / 365);
  const months = Math.min(11, Math.floor((days % 365) / 30));
  return [years && `${years} yr`, months && `${months} mo`].filter(Boolean).join(' ');
}

/** Shows text exactly as written, with links that can't be clicked. */
export function codeBox(text: string): string {
  // A hidden space between backticks stops the text from closing the box.
  const safe = text.replace(/`(?=`)/g, '`\u200b');
  return `\`\`\`\n${safe.length > SHOWN_TEXT ? `${safe.slice(0, SHOWN_TEXT).toWellFormed()}…` : safe}\n\`\`\``;
}

/** Keeps the staff channel in step with the saved alerts. */
export class Alerts {
  private readonly running = new Map<number, Promise<unknown>>();

  constructor(private readonly client: Client, private readonly store: Store, private readonly guildId: string) {}

  async idle() { await Promise.all(this.running.values()); }

  /** Posts an alert or updates its post. A failure is logged, and tried again every minute. */
  async sync(id: number) {
    const error = await this.inTurn(id);
    if (error) log.error(`Posting alert ${id}`, error);
  }

  /** Tries again for every post that is missing or out of date. */
  async retry() {
    const errors = [];
    for (const id of this.store.unsynced()) errors.push(await this.inTurn(id));
    const failed = errors.filter(Boolean);
    if (failed.length) log.error(`Posting ${plural(failed.length, 'alert')}`, failed[0]);
  }

  /** One update at a time per alert, so an older one can't land last. Resolves to the error, if any. */
  private inTurn(id: number): Promise<unknown> {
    const turn = (this.running.get(id) ?? Promise.resolve()).then(() => this.write(id)).then(() => null, error => error ?? new Error()).finally(() => {
      if (this.running.get(id) === turn) this.running.delete(id);
    });
    this.running.set(id, turn);
    return turn;
  }

  private async write(id: number) {
    const alert = this.store.alert(id);
    if (!alert || (alert.level === 'low' && !alert.staffMessageId)) return;
    if (alert.staffMessageId) {
      const channel = await this.channel(alert.staffChannelId);
      await channel.messages.edit(alert.staffMessageId, this.render(alert));
      return this.store.synced(id);
    }
    const channel = await this.channel(this.store.get('staffChannelId'));
    const roles = this.store.get('trial') ? [] : this.rolesFor(alert.level);
    const post = await channel.send({
      ...this.render(alert),
      content: roles.map(role => `<@&${role}>`).join(' ') || undefined,
      allowedMentions: { parse: [], roles },
      // If Discord saved an earlier try but its answer was lost, this returns that post instead of a second one.
      nonce: `alert-${id}`, enforceNonce: true,
    });
    this.store.posted(id, channel.id, post.id, roles.length ? alert.level : null);
  }

  private async channel(id: string | null) {
    if (!id) throw new SetupError('No staff channel is set. Choose one with /herald setup.');
    const channel = await this.client.channels.fetch(id);
    if (!channel?.isSendable()) throw new SetupError('Herald can\'t post in the staff channel.');
    return channel;
  }

  /** Medium alerts ping media. High alerts ping staff and media. */
  private rolesFor(level: Level) {
    return [...new Set([...(level === 'high' ? this.store.get('staffRoles') : []), ...this.store.get('mediaRoles')])];
  }

  private render(alert: Alert): Pick<MessageCreateOptions, 'embeds' | 'components'> {
    const first = this.store.copies(alert.id).find(copy => !copy.removedAt);
    const joined = alert.joinedAt === null ? 'time in the server unknown' : `in the server ${timeInServer(alert.joinedAt, alert.createdAt)}`;
    const reasons = alert.reasons.map(reason => RULE_LABELS[reason.rule] + ('points' in reason ? ` +${reason.points}` : ''));
    const embed = new EmbedBuilder()
      .setColor(LOOK[alert.level].color)
      .setTitle(`${LOOK[alert.level].icon} ${alert.level.toUpperCase()} (${alert.score})`)
      .setDescription([
        `<@${alert.authorId}> (${escapeMarkdown(alert.authorName ?? 'unknown', { maskedLink: true })}) · ${joined} · ${plural(this.store.earlierAlerts(alert.id), 'earlier alert')} in 30 days`,
        codeBox(alert.content ?? ''),
        `**Why:** ${reasons.join(' · ')}`,
      ].join('\n'))
      .setFooter({ text: `Alert ${alert.id}${this.store.get('trial') ? ' · Trial mode: nobody was pinged' : ''}` })
      .setTimestamp(alert.createdAt);
    const buttons = first ? [new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Open message').setURL(messageLink(first.channelId, first.messageId, this.guildId))] : [];
    return { embeds: [embed], components: buttons.length ? [new ActionRowBuilder<ButtonBuilder>().addComponents(buttons)] : [] };
  }
}
