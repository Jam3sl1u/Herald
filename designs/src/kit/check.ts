import { cleanText } from '../rules/clean.js';
import { DEFAULT_POINTS, PATTERNS, RULE_LABELS, type PointRule, type RuleName } from '../rules/rules.js';
import { score, type Level } from '../rules/score.js';

export type { Level, RuleName };
export type Post = { text: string; days: number; channels: number };
export type Reason = { rule: RuleName; label: string; points: number };
export type Result = { level: Level | 'none'; score: number; automatic: boolean; reasons: Reason[] };

const DAY = 86_400_000;

/** Runs Herald's real rules on a post, as if it had just been sent. */
export function check({ text, days, channels }: Post): Result {
  const now = Date.now();
  const { level, score: total, reasons } = score({
    text, attachments: [], at: now, joinedAt: now - days * DAY, accountCreatedAt: now - 900 * DAY,
    pings: 0, pingsEveryone: /@(everyone|here)\b/.test(text), channels, copiesInChannel: 1, trusted: false,
  });
  return {
    level, score: total,
    automatic: reasons.some(reason => 'level' in reason),
    reasons: reasons.map(reason => ({ rule: reason.rule, label: RULE_LABELS[reason.rule], points: 'points' in reason ? reason.points : 0 })),
  };
}

/** What Herald does at each level, in the words the bot's own docs use. */
export const OUTCOME: Record<Level | 'none', { name: string; does: string }> = {
  none: { name: 'Not flagged', does: 'Nothing is saved. Herald forgets it.' },
  low: { name: 'Low', does: 'Listed in the 6 pm summary. Nobody is pinged.' },
  medium: { name: 'Medium', does: 'Goes to the staff channel and pings the media team.' },
  high: { name: 'High', does: 'Pings staff and media, and goes to Telegram.' },
};

/** Posts to try. The first is the one the bot's docs use throughout. */
export const POSTS: (Post & { name: string })[] = [
  { name: 'MacBook giveaway', text: 'Giving away my MacBook for free, dm me', days: 700, channels: 4 },
  { name: 'Nitro link', text: 'free nitro https://dlscord-gift.com/x', days: 900, channels: 1 },
  { name: 'Easy money', text: 'Earn $500/week from home, WhatsApp me', days: 400, channels: 1 },
  { name: 'Concert tickets', text: 'Selling 2 concert tickets $80 each, text me', days: 400, channels: 1 },
  { name: 'Free dinner', text: 'Free dinner at fellowship tonight!', days: 1, channels: 1 },
];

const WORDING: [PointRule, RegExp][] = [
  ['pricey_giveaway', PATTERNS.giveaway], ['pricey_giveaway', PATTERNS.pricey], ['selling', PATTERNS.selling], ['money_bait', PATTERNS.money],
  ['off_platform', PATTERNS.offPlatform], ['asks_dm', PATTERNS.asksDm], ['pressure', PATTERNS.pressure],
];

/** Splits a post into words, each with the points of the rule its wording set off. */
export function weigh(text: string, reasons: Reason[]): { word: string; points: number; rule: RuleName | null }[] {
  const lower = text.toLowerCase();
  const marks: { from: number; to: number; rule: RuleName; points: number }[] = [];
  const hit = new Map(reasons.map(reason => [reason.rule, reason]));
  for (const [rule, pattern] of WORDING) {
    const reason = hit.get(rule) ?? (rule === 'pricey_giveaway' ? hit.get('giveaway') : undefined);
    if (!reason) continue;
    for (const found of lower.matchAll(new RegExp(pattern.source, 'g'))) marks.push({ from: found.index, to: found.index + found[0].length, rule: reason.rule, points: reason.points });
  }
  const link = hit.get('fake_site') ?? hit.get('link_mismatch') ?? hit.get('unknown_link');
  if (link) for (const found of text.matchAll(/https?:\/\/\S+|\b(?:bit\.ly|tinyurl\.com|discord\.gg)\/\S+/gi)) marks.push({ from: found.index, to: found.index + found[0].length, rule: link.rule, points: link.points || DEFAULT_POINTS.repeat_many });
  const disguised = hit.get('disguised');
  return [...text.matchAll(/\S+/g)].map(({ 0: word, index }) => {
    const best = marks.filter(mark => mark.from < index + word.length && mark.to > index).sort((a, b) => b.points - a.points)[0];
    if (!best && disguised && (word.length === 1 || cleanText(word).disguised)) return { word, points: disguised.points, rule: disguised.rule };
    return { word, points: best?.points ?? 0, rule: best?.rule ?? null };
  });
}
