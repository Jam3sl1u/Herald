import { DiscordAPIError, escapeMarkdown, type Client } from 'discord.js';
import { log } from './log.js';
import type { Alert } from './store.js';
import { listOf } from './text.js';

type Reasons = Pick<Alert, 'reasons' | 'score' | 'flaggedBy'>;

/** True when the message was flagged for its language, and would not have been flagged as a scam. */
function isLanguage({ reasons, score }: Reasons) {
  const has = (rule: string) => reasons.some(reason => reason.rule === rule);
  return has('harmful_word') && score < 25 && !has('fake_site') && !has('link_mismatch');
}

/** True when staff picked a message that Herald wouldn't have flagged. */
const isStaffCall = ({ reasons, score, flaggedBy }: Reasons) => flaggedBy !== null && score < 25 && reasons.every(reason => 'points' in reason);

/** The one message a member gets after a deletion. It has no links and never repeats what they wrote. */
export function warningText(alert: Reasons, server: string, channels: string[]): string {
  const language = isLanguage(alert);
  const why = language ? 'broke our language guidelines' : isStaffCall(alert) ? 'broke the server\'s rules' : 'looked like a scam or spam';
  const shown = channels.slice(0, 10).map(name => `**#${escapeMarkdown(name)}**`);
  if (channels.length > 10) shown.push(`${channels.length - 10} more`);
  return [
    `Hi, a staff member in **${escapeMarkdown(server)}** removed your message in ${listOf(shown)} because it ${why}. Please don't post it again.`,
    ...(why !== 'looked like a scam or spam' ? [] : ['If you didn\'t write it, someone may have access to your account. Change your password and turn on two-factor login.']),
    'If you think this was a mistake, please message a staff member in the server. Replies here aren\'t read.',
  ].join('\n\n');
}

/** Sends the DM once. "failed" means it certainly didn't arrive, "unconfirmed" that nobody can tell. */
export async function sendWarning(client: Client, alert: Alert, text: string): Promise<'sent' | 'failed' | 'unconfirmed'> {
  try {
    await client.users.send(alert.authorId, { content: text, nonce: `warning-${alert.id}`, enforceNonce: true });
    return 'sent';
  } catch (error) {
    // Discord uses these when DMs are off, or when the member left.
    if (error instanceof DiscordAPIError && (error.code === 50007 || error.code === 50278)) return 'failed';
    log.error(`Sending the warning for alert ${alert.id}`, error);
    return error instanceof DiscordAPIError ? 'failed' : 'unconfirmed';
  }
}
