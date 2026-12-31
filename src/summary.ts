import { messageLink } from 'discord.js';
import { DateTime } from 'luxon';
import type { Alerts } from './alerts.js';
import { RULE_LABELS, type RuleName } from './rules.js';
import type { Store } from './store.js';
import { pages, plural } from './text.js';

const ZONE = 'America/Los_Angeles';
const HOUR = 18;
const DAY = 86_400_000;

/** The Pacific date whose summary is due now, or null before 6 pm. */
export function summaryDate(now: number): string | null {
  const local = DateTime.fromMillis(now, { zone: ZONE });
  return local.hour >= HOUR ? local.toISODate() : null;
}

/** Posts the day's low-risk items once, some time after 6 pm Pacific. */
export async function postSummary(store: Store, alerts: Alerts, guildId: string, now: number) {
  const date = summaryDate(now);
  const last = store.get('lastSummary');
  if (date && date !== last?.date) {
    const lines = summaryLines(store, guildId, last?.at ?? 0, now);
    store.set('summaryPages', [...store.get('summaryPages'), ...pages(lines)]);
    store.set('lastSummary', { date, at: now });
  }
  // Each page is crossed off once it's posted, so trying again never repeats one.
  for (let left = store.get('summaryPages'); left.length; left = left.slice(1)) {
    await alerts.postToStaff(left[0], `summary-${store.get('lastSummary')!.date}-${left.length}`);
    store.set('summaryPages', left.slice(1));
  }
}

function summaryLines(store: Store, guildId: string, since: number, now: number): string[] {
  const local = DateTime.fromMillis(now, { zone: ZONE });
  const low = store.lowAlerts(since, now);
  const isMonday = local.weekday === 1;
  if (!low.length && !isMonday) return [];

  const lines = [`**Daily summary for ${local.toFormat('cccc, LLLL d')}**`];
  if (low.length) lines.push(`${plural(low.length, 'low-risk message')}:`);
  for (const alert of low) {
    const copies = store.copies(alert.id);
    const { channelId, messageId } = copies.find(copy => !copy.removedAt) ?? copies[0];
    const why = alert.reasons.map(reason => RULE_LABELS[reason.rule]).join(', ');
    lines.push(`- <#${channelId}>: ${why}${copies.length > 1 ? ` (${copies.length} copies)` : ''} · [Open](${messageLink(channelId, messageId, guildId)})`);
  }
  if (isMonday) lines.push('', ...weekLines(store, now));

  const trialDays = Math.floor((now - (store.get('trialSince') ?? now)) / DAY);
  if (store.get('trial') && trialDays >= 7) lines.push('', `Trial mode has been on for ${trialDays} days, so nobody is being pinged. When the alerts look right, use \`/herald trial\` to turn it off.`);
  return lines;
}

/** How each rule did in the past 7 days. Many alerts and few deletions suggest a rule is too sensitive. */
function weekLines(store: Store, now: number): string[] {
  const rules = new Map<RuleName, { alerts: number; deleted: number }>();
  for (const { reasons, status } of store.alertsSince(now - 7 * DAY)) {
    for (const rule of new Set(reasons.map(reason => reason.rule))) {
      const count = rules.get(rule) ?? { alerts: 0, deleted: 0 };
      rules.set(rule, { alerts: count.alerts + 1, deleted: count.deleted + (status === 'deleted' ? 1 : 0) });
    }
  }
  if (!rules.size) return ['There were no alerts in the past 7 days.'];
  return ['**Rules in the past 7 days**', ...[...rules].sort(([, a], [, b]) => b.alerts - a.alerts).map(([rule, count]) => `- ${RULE_LABELS[rule]}: ${plural(count.alerts, 'alert')}, ${count.deleted} deleted`)];
}
