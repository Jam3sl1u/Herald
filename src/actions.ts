import { MessageFlags, type ButtonInteraction, type GuildMember } from 'discord.js';
import { button, buttonRow, type Alerts } from './alerts.js';
import { log } from './log.js';
import type { Alert, Store } from './store.js';

type Click = ButtonInteraction<'cached'>;

/** Handles the buttons on alerts. Access is checked on every click, against the current settings. */
export class Actions {
  constructor(private readonly store: Store, private readonly alerts: Alerts) {}

  async button(click: Click) {
    const [area, action, id, about] = click.customId.split(':');
    if (area !== 'alert') return;
    // Discord allows 3 seconds to answer, so answer first.
    await click.deferUpdate();
    if (!this.mayHandle(click.member)) return this.tell(click, 'Only staff, media or the admin list can handle alerts.');
    const alert = this.store.alert(Number(id));
    if (!alert) return this.tell(click, 'This alert has expired.');
    switch (action) {
      case 'claim': return this.claim(click, alert);
      case 'back': return this.handBack(click, alert);
      case 'take-over':
      case 'release': return this.settleClaim(click, alert, action, about);
    }
  }

  private isAdmin(userId: string) { return this.store.get('admins').includes(userId); }
  private mayHandle(member: GuildMember) {
    return this.isAdmin(member.id) || [...this.store.get('staffRoles'), ...this.store.get('mediaRoles')].some(role => member.roles.cache.has(role));
  }

  /** A reply only the person who clicked can see. */
  private async tell(click: Click, content: string, ...buttons: ReturnType<typeof button>[]) {
    await click.followUp({ content, components: buttons.length ? [buttonRow(...buttons)] : [], flags: MessageFlags.Ephemeral });
  }

  /** Why a click didn't work, based on how the alert looks now. */
  private whyNot(id: number, userId: string) {
    const alert = this.store.alert(id);
    if (!alert) return 'This alert has expired.';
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
  }

  /** An admin's choice about someone else's claim. */
  private async settleClaim(click: Click, alert: Alert, action: 'take-over' | 'release', owner: string) {
    if (!this.isAdmin(click.user.id)) return this.tell(click, 'Only the admin list can do that.');
    const done = action === 'release' ? this.store.handBack(alert.id, owner) : this.store.takeOver(alert.id, owner, click.user.id);
    const result = !done ? 'That changed while you were choosing. Please check the alert.' : action === 'release' ? 'Handed back.' : 'It\'s yours.';
    // Failing to answer must not stop the alert from being updated.
    await click.editReply({ content: result, components: [] }).catch(error => log.error('Answering a click', error));
    await this.alerts.sync(alert.id);
  }
}
