import { ActionRowBuilder, ButtonBuilder, ButtonStyle, DiscordAPIError, EmbedBuilder, escapeMarkdown, messageLink, type Client, type MessageCreateOptions } from 'discord.js';
import { SetupError, describeError, log } from './log.js';
import { RULE_LABELS } from './rules.js';
import { isHigher, type Level } from './score.js';
import { EDITED_TO, type Alert, type SavedCopy, type Store } from './store.js';
import type { Telegram } from './telegram.js';
import { listOf, plural } from './text.js';

const LOOK: Record<Level, { icon: string; color: number }> = { high: { icon: '🔴', color: 0xd93025 }, medium: { icon: '🟠', color: 0xf29900 }, low: { icon: '🟡', color: 0xfdd663 } };
const WARNING_RESULT = {
  sent: '✉️ The warning was delivered',
  failed: "✉️ The warning couldn't be delivered. Their DMs are closed, or they left the server.",
  unconfirmed: "✉️ The warning may not have arrived. Herald won't send it again, so message them if it matters.",
};
const DAY = 86_400_000;
const SHOWN_TEXT = 2000;
const KEEP_MS = 30 * DAY;
const BACKUP_AFTER_MS = 10 * 60_000;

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
  return `\`\`\`\n${shorten(safe, SHOWN_TEXT)}\n\`\`\``;
}

/** Cuts text that is too long. If it was edited, its start and its newest text each keep a part. */
export function shorten(text: string, limit: number): string {
  const cut = (part: string, length: number) => (part.length > length ? `${part.slice(0, length).toWellFormed()}…` : part);
  const edit = text.length > limit ? text.lastIndexOf(EDITED_TO) : -1;
  if (edit < 0) return cut(text, limit);
  const newest = cut(text.slice(edit), Math.max(limit / 2, limit - edit));
  return cut(text.slice(0, edit), limit - newest.length) + newest;
}

/** True when Discord says a message or channel no longer exists. */
export const isGone = (error: unknown) => error instanceof DiscordAPIError && (error.code === 10008 || error.code === 10003);

/** A button that `Actions` handles. `about` is the person the click concerns, if it matters. */
export const button = (style: 'Primary' | 'Secondary' | 'Danger', label: string, action: string, alertId: number | string, about = '') =>
  new ButtonBuilder().setStyle(ButtonStyle[style]).setLabel(label).setCustomId(`alert:${action}:${alertId}:${about}`);
export const buttonRow = (...buttons: ButtonBuilder[]) => new ActionRowBuilder<ButtonBuilder>().addComponents(buttons);

/** Keeps the staff channel in step with the saved alerts. */
export class Alerts {
  private readonly running = new Map<string, Promise<unknown>>();
  private readonly waiting = new Map<number, Promise<unknown>>();
  private telegramOpensAt = 0;
  /** For each alert, the last of its posts that someone deleted. */
  private readonly deleted = new Map<number, string>();

  constructor(private readonly client: Client, private readonly store: Store, private readonly guildId: string,
    private readonly telegram: Telegram | null, private readonly now: () => number) {}

  async idle() { while (this.running.size) await Promise.all(this.running.values()); }

  /** Posts an alert or updates its post. A failure is logged, and tried again every minute. */
  async sync(id: number) {
    const error = await this.post(id);
    if (error) log.error(`Posting alert ${id}`, error);
    // Afterwards, so the message can link to the post. In the background, so a slow Telegram holds nothing up.
    if (this.store.alert(id)?.telegram === 'pending') void this.sendTelegram(id);
  }

  /** Sends the Telegram messages that are due. Stops when Telegram is slow or asks for a pause, so it can't hold up the other jobs. */
  async sendTelegrams() {
    for (const id of this.store.telegramDue(this.now())) {
      // Still being posted. Its message goes out right after, with a link to the post.
      if (this.running.has(`post ${id}`)) continue;
      if (!(await this.sendTelegram(id))) return;
    }
  }

  /** Tries again for every post that is missing or out of date. */
  async retry() {
    const errors = [];
    for (const id of this.store.unsynced()) errors.push(await this.post(id));
    const failed = errors.filter(Boolean);
    if (failed.length) log.error(`Posting ${plural(failed.length, 'alert')}`, failed[0]);
  }

  /** Clears the text of alerts older than 30 days. Returns how many there were. */
  clearOld() {
    const ids = this.store.expired(this.now() - KEEP_MS, false);
    for (const id of ids) this.store.clear(id);
    if (ids.length) this.store.emptyLog();
    return ids.length;
  }

  /** Removes alerts older than 30 days, here and in the staff channel. Posts that can't be changed are tried again daily. */
  expireOld() {
    const now = this.now();
    const retry = now - this.store.get('lastCleanup') >= DAY;
    const ids = this.store.expired(now - KEEP_MS, retry);
    // Text goes first, so a problem with Discord can't keep it here.
    this.clearOld();
    if (retry) this.store.set('lastCleanup', now);
    // In the background, because Discord allows few edits at a time and the other jobs shouldn't wait.
    void this.inTurn('cleanup', async () => {
      for (const id of ids) {
        const error = await this.inTurn(`post ${id}`, () => this.expire(id));
        if (error) log.error(`Expiring alert ${id}`, error);
      }
      if (ids.length) this.store.emptyLog();
    });
  }

  private async expire(id: number) {
    const alert = this.store.alert(id);
    if (alert?.staffMessageId) {
      try {
        const channel = await this.channel(alert.staffChannelId);
        await channel.messages.edit(alert.staffMessageId, { content: 'Alert expired.', embeds: [], components: [] });
      } catch (error) {
        if (!isGone(error)) throw error;
      }
    }
    this.store.remove(id);
  }

  /** Pings the admin list, and tells Telegram, about high alerts nobody took within 10 minutes. */
  async backupPings() {
    const late = this.store.escalate(this.now() - BACKUP_AFTER_MS, this.now());
    if (this.store.get('trial')) return this.store.clearBackupPings(this.now());
    for (const id of this.telegram ? late : []) {
      this.store.queueTelegram(id, this.now());
      void this.sendTelegram(id);
    }
    const due = this.store.backupPingsDue();
    if (!due.length) return;
    const admins = await this.presentAdmins();
    for (const id of due) {
      const error = await this.inTurn(`backup ${id}`, () => this.backupPing(id, admins));
      if (error) log.error(`Backup ping for alert ${id}`, error);
    }
  }

  /** The admin list without people who left. Someone who can't be looked up stays on it. */
  private async presentAdmins() {
    const guild = this.client.guilds.cache.get(this.guildId)!;
    const present: string[] = [];
    for (const admin of this.store.get('admins')) {
      const left = await guild.members.fetch({ user: admin, force: true }).then(() => false, error => error instanceof DiscordAPIError && error.code === 10007);
      if (!left) present.push(admin);
    }
    return present;
  }

  private async backupPing(id: number, users: string[]) {
    try {
      await this.sendBackupPing(id, users);
    } catch (error) {
      if (!isGone(error)) throw error;
      // Staff replaced the channel. Post the alert in the new one, so the ping has something to point at.
      this.forgetPost(this.store.alert(id)!);
      const problem = await this.post(id);
      if (problem) throw problem;
      await this.sendBackupPing(id, users);
    }
  }

  private async sendBackupPing(id: number, users: string[]) {
    // Another round may have done it while this one waited its turn.
    if (!this.store.backupPingsDue().includes(id)) return;
    const alert = this.store.alert(id)!;
    const channel = await this.channel(alert.staffChannelId ?? this.store.get('staffChannelId'));
    const roles = users.length ? [] : this.store.get('staffRoles');
    await channel.send({
      content: `⏰ Nobody has taken this high alert yet. ${[...users.map(user => `<@${user}>`), ...roles.map(role => `<@&${role}>`)].join(' ')}`,
      allowedMentions: { parse: [], users, roles },
      ...(alert.staffMessageId ? { reply: { messageReference: alert.staffMessageId, failIfNotExists: false } } : {}),
      nonce: `backup-${id}`, enforceNonce: true,
    });
    this.store.backupPinged(id, this.now());
  }

  /** Runs work with the same name one at a time, so an older update can't land last. Resolves to the error, if any. */
  private inTurn(name: string, work: () => Promise<void>): Promise<unknown> {
    const turn = (this.running.get(name) ?? Promise.resolve()).then(work).then(() => null, error => error ?? new Error()).finally(() => {
      if (this.running.get(name) === turn) this.running.delete(name);
    });
    this.running.set(name, turn);
    return turn;
  }

  /** Joins a write that hasn't started yet, so a flood of copies needs only a few edits. */
  private post(id: number) {
    const next = this.waiting.get(id) ?? this.inTurn(`post ${id}`, () => this.write(id));
    this.waiting.set(id, next);
    return next;
  }

  private async write(id: number): Promise<void> {
    this.waiting.delete(id);
    const alert = this.store.alert(id);
    if (!alert || alert.content === null || (alert.level === 'low' && !alert.staffMessageId)) return;
    const isNews = isHigher(alert.level, alert.pingedLevel ?? 'none');
    const trial = this.store.get('trial');
    const tellPeople = isNews && !alert.flaggedBy && !trial;
    if (isNews && trial && alert.level === 'high') this.store.backupPinged(id, this.now());
    if (tellPeople && this.telegram && alert.level === 'high' && !alert.telegram) this.store.queueTelegram(id, this.now());
    const roles = tellPeople ? this.rolesFor(alert.level) : [];
    const mentions = roles.map(role => `<@&${role}>`).join(' ');
    const allowedMentions = { parse: [], roles };

    if (alert.staffMessageId) {
      try {
        const channel = await this.channel(alert.staffChannelId);
        const sent = this.render(alert);
        await channel.messages.edit(alert.staffMessageId, sent);
        // Editing a post never pings, so say it in a reply.
        if (roles.length) await channel.send({ content: `${mentions} Alert ${id} is now ${alert.level}.`, allowedMentions, reply: { messageReference: alert.staffMessageId, failIfNotExists: false }, nonce: `alert-${id}-${alert.level}`, enforceNonce: true });
        return this.store.synced(id, alert.level, this.changedSince(id, sent));
      } catch (error) {
        if (!isGone(error)) throw error;
        this.forgetPost(alert);
        // The alert may have changed while Discord was answering, so start over.
        return this.write(id);
      }
    }
    const channel = await this.channel(this.store.get('staffChannelId'));
    // If Discord saved an earlier try but its answer was lost, the nonce returns that post instead of making a second one.
    // It holds 25 characters. Naming the post being replaced stops Discord from returning that one.
    const sent = this.render(alert);
    const post = await channel.send({ ...sent, content: mentions || undefined, allowedMentions, nonce: `${id}-${this.deleted.get(id)?.slice(-16) ?? 'new'}`, enforceNonce: true });
    this.store.posted(id, channel.id, post.id, alert.level, this.changedSince(id, sent));
  }

  private forgetPost({ id, staffMessageId }: Alert) {
    if (staffMessageId) this.deleted.set(id, staffMessageId);
    this.store.unpost(id);
  }

  /** True when the alert changed while Discord was answering, so its post is already out of date. */
  private changedSince(id: number, sent: unknown) {
    const alert = this.store.alert(id);
    return alert !== null && JSON.stringify(this.render(alert)) !== JSON.stringify(sent);
  }

  /** Returns false when Telegram doesn't answer, or asks Herald to wait. */
  private async sendTelegram(id: number): Promise<boolean> {
    let working = true;
    const error = await this.inTurn(`telegram ${id}`, async () => {
      const alert = this.store.alert(id);
      if (!this.telegram || alert?.telegram !== 'pending' || alert.telegramNextAt! > this.now()) return;
      if (alert.status === 'deleted' || this.store.get('trial')) return this.store.dropTelegram(id);
      // Someone has it. If they hand it back, Telegram still hears that nobody does.
      if (alert.status === 'claimed' && alert.escalatedAt) return;
      if (this.telegramOpensAt > this.now()) { working = false; return; }
      const failure = await this.telegram.send(this.telegramText(alert));
      // A refusal, such as a bad token, is quick and may be different for the next message.
      working = !failure?.code && !failure?.retryAfterMs;
      // Being asked to wait is not a failed try. Telegram allows about 20 messages a minute in a group.
      if (failure?.retryAfterMs) this.store.telegramLater(id, this.telegramOpensAt = this.now() + failure.retryAfterMs);
      // A little under a minute, so the next one-minute round picks it up.
      else this.store.telegramTried(id, !failure, this.now() + 50_000);
      this.store.set('lastTelegram', { at: this.now(), error: failure && describeError(failure) });
      if (failure) log.error(`Sending alert ${id} to Telegram`, failure);
    });
    if (error) log.error(`Sending alert ${id} to Telegram`, error);
    if (this.store.alert(id)?.telegram === 'failed') await this.sync(id);
    return working;
  }

  /** Leaves out the message and the member's name, because Telegram is outside the server. */
  private telegramText(alert: Alert) {
    const copies = this.store.copies(alert.id);
    const names = [...new Set(copies.map(copy => `#${this.channelName(copy.channelId)}`))];
    const shown = names.length > 5 ? [...names.slice(0, 5), `${names.length - 5} more`] : names;
    return [
      `${alert.escalatedAt ? '⏰ Nobody has taken this high alert yet, in' : '🔴 High alert in'} ${listOf(shown)}`,
      `Why: ${alert.reasons.map(reason => RULE_LABELS[reason.rule]).join(', ')}`,
      alert.staffMessageId ? messageLink(alert.staffChannelId!, alert.staffMessageId, this.guildId) : messageLink(copies[0].channelId, copies[0].messageId, this.guildId),
    ].join('\n');
  }

  private async channel(id: string | null) {
    if (!id) throw new SetupError('No staff channel is set. Choose one with /herald setup.');
    const channel = await this.client.channels.fetch(id);
    if (!channel?.isSendable()) throw new SetupError('Herald can\'t post in the staff channel.');
    return channel;
  }

  /** Posts plain text in the staff channel without pinging anyone. Posting the same nonce again soon after does nothing. */
  async postToStaff(content: string, nonce: string) {
    const channel = await this.channel(this.store.get('staffChannelId'));
    await channel.send({ content, allowedMentions: { parse: [] }, nonce, enforceNonce: true });
  }

  /** Medium alerts ping media. High alerts ping staff and media. */
  private rolesFor(level: Level) {
    return [...new Set([...(level === 'high' ? this.store.get('staffRoles') : []), ...this.store.get('mediaRoles')])];
  }

  private render(alert: Alert): Pick<MessageCreateOptions, 'embeds' | 'components'> {
    const copies = this.store.copies(alert.id);
    const left = copies.filter(copy => !copy.removedAt);
    const joined = alert.joinedAt === null ? 'time in the server unknown' : `in the server ${timeInServer(alert.joinedAt, alert.createdAt)}`;
    const reasons = alert.reasons.map(reason => RULE_LABELS[reason.rule] + ('points' in reason ? ` +${reason.points}` : ''));
    const embed = new EmbedBuilder()
      .setColor(LOOK[alert.level].color)
      .setTitle(alert.flaggedBy ? '🚩 Flagged by staff' : `${LOOK[alert.level].icon} ${alert.level.toUpperCase()} (${alert.score})`)
      .setDescription([
        `<@${alert.authorId}> (${escapeMarkdown(alert.authorName ?? 'unknown', { maskedLink: true })}) · ${joined} · ${plural(this.store.earlierAlerts(alert.id), 'earlier alert')} in 30 days`,
        codeBox(alert.content || '(no text)'),
        alert.flaggedBy && `🚩 Flagged by <@${alert.flaggedBy}>`,
        reasons.length > 0 && `**Why:** ${reasons.join(' · ')}`,
        ...this.outcome(alert, copies),
        alert.status !== 'deleted' && !left.length && '🗑️ The message is already gone. Herald didn\'t delete it.',
        alert.status === 'claimed' && `👤 <@${alert.claimedBy}> is taking care of this`,
        alert.telegram === 'failed' && "📵 The Telegram message couldn't be sent",
        alert.edited && '✏️ Edited after it was posted',
      ].filter(Boolean).join('\n'))
      .setFooter({ text: `Alert ${alert.id}${this.store.get('trial') ? ' · Trial mode: nobody was pinged' : ''}` })
      .setTimestamp(alert.createdAt);
    if (alert.status === 'deleted') {
      if (left.length && alert.warning !== 'pending') embed.addFields({ name: `⚠ Couldn't delete ${plural(left.length, 'copy', 'copies')}`, value: this.links(left) });
    } else if (copies.length > 1) embed.addFields({ name: `⚠ Posted ${copies.length} times in ${plural(new Set(copies.map(copy => copy.channelId)).size, 'channel')}`, value: [this.links(left), left.length < copies.length && `${copies.length - left.length} already gone`].filter(Boolean).join(' · ') });
    const buttons: ButtonBuilder[] = [];
    if (alert.status !== 'deleted') buttons.push(left.length ? button('Danger', 'Delete and warn', 'delete', alert.id) : button('Danger', 'Send warning', 'delete', alert.id));
    if (alert.status === 'open') buttons.push(button('Primary', "I'll take care of it", 'claim', alert.id));
    if (alert.status === 'claimed') buttons.push(button('Secondary', 'Hand it back', 'back', alert.id));
    if (left.length && alert.status !== 'deleted') buttons.push(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Open message').setURL(messageLink(left[0].channelId, left[0].messageId, this.guildId)));
    return { embeds: [embed], components: buttons.length ? [buttonRow(...buttons)] : [] };
  }

  /** What happened after someone confirmed "Delete and warn". */
  private outcome(alert: Alert, copies: SavedCopy[]): string[] {
    if (alert.status !== 'deleted') return [];
    if (alert.warning === 'pending') return [`🗑️ <@${alert.deletedBy}> is deleting this and warning the member…`];
    // Copies removed before the confirmation were deleted by someone else.
    const byHerald = copies.filter(copy => copy.removedAt && copy.removedAt >= alert.deletedAt!).length;
    const before = copies.filter(copy => copy.removedAt).length - byHerald;
    const done = byHerald ? `deleted ${plural(byHerald, 'copy', 'copies')}${before ? `. ${before} already gone` : ''}` : 'sent a warning. The message was already gone.';
    return [`🗑️ <@${alert.deletedBy}> ${done}`, WARNING_RESULT[alert.warning!]];
  }

  /** The channel's name, for text that leaves the staff channel. A thread gives its channel's name, because members write thread titles. */
  channelName(id: string): string {
    const channel = this.client.channels.cache.get(id);
    return (channel?.isThread() ? channel.parent?.name : channel && 'name' in channel && channel.name) || 'a channel';
  }

  /** A link to every copy, or as many as fit in one field. */
  private links(copies: SavedCopy[]) {
    let value = '';
    for (const [i, copy] of copies.entries()) {
      const channel = this.client.channels.cache.get(copy.channelId);
      const name = escapeMarkdown((channel?.isThread() ? channel.name : this.channelName(copy.channelId)).replace(/[[\]]/g, '').slice(0, 40));
      const link = `${i ? ' · ' : ''}[#${name}](${messageLink(copy.channelId, copy.messageId, this.guildId)})`;
      if (value.length + link.length > 990) return `${value} and ${copies.length - i} more`;
      value += link;
    }
    return value;
  }
}
