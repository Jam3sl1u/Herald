import { MessageFlags, Routes, type ButtonInteraction, type Client, type GuildMember, type MessageContextMenuCommandInteraction } from 'discord.js';
import { button, buttonRow, isGone, type Alerts } from './alerts.js';
import { log } from './log.js';
import type { Alert, Store } from './store.js';
import { plural } from './text.js';
import { sendWarning, warningText } from './warning.js';
import type { Watcher } from './watch.js';

type Click = ButtonInteraction<'cached'>;
type MenuClick = MessageContextMenuCommandInteraction<'cached'>;
const NOT_ALLOWED = 'Only staff, media or the admin list can do that.';

/** Handles the buttons on alerts, and the right-click action. Access is checked on every click, against the current settings. */
export class Actions {
  constructor(private readonly client: Client, private readonly store: Store, private readonly alerts: Alerts, private readonly watcher: Watcher, private readonly now: () => number) {}

  async button(click: Click) {
    const [area, action, id, about] = click.customId.split(':');
    if (area !== 'alert') return;
    // Discord allows 3 seconds to answer, so answer first.
    await click.deferUpdate();
    if (!this.mayHandle(click.member)) return this.tell(click, NOT_ALLOWED);
    if (action === 'cancel') return this.close(click, 'Canceled. Nothing was changed.');
    if (action === 'confirm-message') return this.flagAndDelete(click, id, about);
    const alert = this.store.alert(Number(id));
    if (!alert || alert.content === null) return this.tell(click, 'This alert has expired.');
    switch (action) {
      case 'claim': return this.claim(click, alert);
      case 'back': return this.handBack(click, alert);
      case 'delete': return this.askToDelete(click, alert);
      case 'confirm': return this.deleteAndWarn(click, alert, about === 'warn-only');
      case 'take-over':
      case 'release': return this.settleClaim(click, alert, action, about);
    }
  }

  private isAdmin(userId: string) { return this.store.get('admins').includes(userId); }
  private mayHandle(member: GuildMember) {
    return this.isAdmin(member.id) || [...this.store.get('staffRoles'), ...this.store.get('mediaRoles')].some(role => member.roles.cache.has(role));
  }

  /** A reply only the person who clicked can see. */
  private async tell(click: Click | MenuClick, content: string, ...buttons: ReturnType<typeof button>[]) {
    const answer = { content, components: buttons.length ? [buttonRow(...buttons)] : [] };
    if (click.isButton()) await click.followUp({ ...answer, flags: MessageFlags.Ephemeral });
    else await click.editReply(answer);
  }

  /** Why a click didn't work, based on how the alert looks now. */
  private whyNot(id: number, userId: string) {
    const alert = this.store.alert(id);
    if (!alert || alert.content === null) return 'This alert has expired.';
    if (alert.status === 'deleted') return `This message was already deleted by <@${alert.deletedBy}>.`;
    if (alert.status === 'open') return 'Nobody has this alert right now.';
    return alert.claimedBy === userId ? 'You already have this one.' : `<@${alert.claimedBy}> is already taking care of this.`;
  }

  private async claim(click: Click, alert: Alert) {
    if (!this.store.claim(alert.id, click.user.id)) await this.tell(click, this.whyNot(alert.id, click.user.id));
    await this.alerts.sync(alert.id);
  }

  private async handBack(click: Click, alert: Alert) {
    const me = click.user.id;
    if (alert.status === 'claimed' && alert.claimedBy !== me && this.isAdmin(me)) {
      return this.tell(click, `<@${alert.claimedBy}> has this one. What would you like to do?`,
        button('Primary', 'Take it over', 'take-over', alert.id, alert.claimedBy!), button('Secondary', 'Hand it back', 'release', alert.id, alert.claimedBy!));
    }
    if (!this.store.handBack(alert.id, me)) await this.tell(click, this.whyNot(alert.id, me));
    await this.alerts.sync(alert.id);
    await this.alerts.backupPings();
  }

  /** An admin's choice about someone else's claim. */
  private async settleClaim(click: Click, alert: Alert, action: 'take-over' | 'release', owner: string) {
    if (!this.isAdmin(click.user.id)) return this.tell(click, 'Only the admin list can do that.');
    const done = action === 'release' ? this.store.handBack(alert.id, owner) : this.store.takeOver(alert.id, owner, click.user.id);
    const result = !done ? 'That changed while you were choosing. Please check the alert.' : action === 'release' ? 'Handed back.' : 'It\'s yours.';
    await this.close(click, result);
    await this.alerts.sync(alert.id);
    await this.alerts.backupPings();
  }

  /** Replaces a private question with its answer. Failing to do so never stops the work itself. */
  private async close(click: Click, content: string) {
    await click.editReply({ content, components: [] }).catch(error => log.error('Answering a click', error));
  }

  // Delete and warn

  /** Once an alert is claimed, only the claimer or an admin may delete. */
  private mayDelete(alert: Alert, userId: string) {
    return alert.status === 'open' || (alert.status === 'claimed' && (alert.claimedBy === userId || this.isAdmin(userId)));
  }

  private async askToDelete(click: Click | MenuClick, alert: Alert) {
    if (!this.mayDelete(alert, click.user.id)) {
      await this.tell(click, this.whyNot(alert.id, click.user.id));
      return this.alerts.sync(alert.id);
    }
    const left = this.store.copies(alert.id).filter(copy => !copy.removedAt).length;
    const team = await this.teamNote(click, alert.authorId);
    const cancel = button('Secondary', 'Cancel', 'cancel', alert.id);
    if (!left) return this.tell(click, `Send <@${alert.authorId}> a warning? The message is already gone.${team}`, button('Danger', 'Yes, send it', 'confirm', alert.id, 'warn-only'), cancel);
    await this.tell(click, `Delete ${left === 1 ? 'this message' : plural(left, 'copy', 'copies')} and warn <@${alert.authorId}>?${team}`, button('Danger', 'Yes, delete and warn', 'confirm', alert.id), cancel);
  }

  /** An extra line for the question when the author is staff, media or an admin. */
  private async teamNote(click: Click | MenuClick, authorId: string) {
    const author = await click.guild.members.fetch(authorId).catch(() => null);
    return author && this.mayHandle(author) ? ' **They are part of the team**, so please double-check.' : '';
  }

  /** Right-click > Apps > Delete and warn. */
  async menu(click: MenuClick) {
    await click.deferReply({ flags: MessageFlags.Ephemeral });
    const message = click.targetMessage;
    if (!this.mayHandle(click.member)) return this.tell(click, NOT_ALLOWED);
    if (message.author.bot || message.webhookId || message.system) return this.tell(click, 'That was posted by a bot or by Discord, so there is nobody to warn.');
    const alert = this.store.alertForMessage(message.id);
    if (alert) return this.askToDelete(click, alert);
    // Nothing is saved until they confirm, so the button carries the message's address.
    await this.tell(click, `Delete this message and warn <@${message.author.id}>?${await this.teamNote(click, message.author.id)}`,
      button('Danger', 'Yes, delete and warn', 'confirm-message', message.channelId, message.id), button('Secondary', 'Cancel', 'cancel', 0));
  }

  /** Records a message that staff picked by hand, then deletes it like any other alert. */
  private async flagAndDelete(click: Click, channelId: string, messageId: string) {
    const channel = await this.client.channels.fetch(channelId);
    if (!channel?.isTextBased()) return this.close(click, 'Herald can\'t open that channel.');
    const message = await channel.messages.fetch(messageId).catch(error => { if (isGone(error)) return null; throw error; });
    if (!message) return this.close(click, 'That message is already gone. Nobody was warned.');
    const author = await click.guild.members.fetch(message.author.id).catch(() => null);
    const alert = this.store.alertForMessage(messageId) ?? this.watcher.flagByHand(message, author, click.user.id);
    if (alert) await this.deleteAndWarn(click, alert, false);
  }

  private async deleteAndWarn(click: Click, alert: Alert, warnOnly: boolean) {
    // They agreed to a warning, not to deleting something new.
    if (warnOnly && this.store.copies(alert.id).some(copy => !copy.removedAt)) return this.close(click, 'They posted it again, so nothing was sent. Please check the alert.');
    // Nothing may wait between this check and marking the alert, so only one person can get through.
    if (!this.mayDelete(alert, click.user.id) || !this.store.markDeleted(alert.id, click.user.id, this.now())) return this.close(click, this.whyNot(alert.id, click.user.id));
    // A low alert has no post, so right-clicking its message counts as picking it by hand.
    this.store.flagByHand(alert.id, click.user.id);
    await this.close(click, 'Working on it…');
    let deleted = 0, left = 0;
    for (const copy of this.store.copies(alert.id).filter(copy => !copy.removedAt)) {
      try {
        await this.client.rest.delete(Routes.channelMessage(copy.channelId, copy.messageId));
        deleted++;
      } catch (error) {
        if (!isGone(error)) {
          log.error(`Deleting a copy for alert ${alert.id}`, error);
          left++;
          continue;
        }
      }
      this.store.markRemoved(copy.messageId, this.now());
    }

    // With nothing left to delete, they still get the warning.
    if (left && !deleted) {
      this.store.undoDelete(alert.id);
      await this.close(click, 'Herald couldn\'t delete anything, so no warning was sent. Check its permissions with `/herald status`, then try again.');
    } else {
      const removed = this.store.copies(alert.id).filter(copy => copy.removedAt);
      const channels = [...new Set(removed.map(copy => this.alerts.channelName(copy.channelId)))];
      this.store.setWarning(alert.id, await sendWarning(this.client, alert, warningText(alert, click.guild.name, channels)));
      await this.close(click, 'Done. The result is on the alert.');
    }
    await this.alerts.sync(alert.id);
  }
}
