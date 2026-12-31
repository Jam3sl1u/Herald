import { cleanText } from './clean.js';
import { checkLinks } from './links.js';
import { DEFAULT_POINTS, PATTERNS, type AutomaticRule, type PointRule } from './rules.js';

export type Level = 'low' | 'medium' | 'high';
export type HarmfulWord = { value: string; level: Level };
/** What admins can change. Words and phrases must already be cleaned with `cleanText`. */
export type Rules = { points: Record<PointRule, number>; harmful: HarmfulWord[]; safePhrases: string[]; goodSites: string[] };
export const DEFAULT_RULES: Rules = { points: DEFAULT_POINTS, harmful: [], safePhrases: [], goodSites: [] };

/** One message and its context. Times are Unix milliseconds. */
export type ScoreInput = {
  text: string;
  attachments: string[];
  at: number;
  /** Null when unknown, for example because the member left. */
  joinedAt: number | null;
  accountCreatedAt: number;
  pings: number;
  pingsEveryone: boolean;
  /** Channels holding this message, and copies in this one channel, in the last 10 minutes. */
  channels: number;
  copiesInChannel: number;
  trusted: boolean;
};
export type Reason = { rule: PointRule; points: number } | { rule: AutomaticRule; level: Level };
export type Score = { level: Level | 'none'; score: number; reasons: Reason[] };

export const LEVELS = ['none', 'low', 'medium', 'high'] as const;
export const isHigher = (a: Level | 'none', b: Level | 'none') => LEVELS.indexOf(a) > LEVELS.indexOf(b);

const DAY = 86_400_000;
const MIN_REPEAT_LENGTH = 15;
/** How Discord writes custom emoji and mentions. */
const DISCORD_CODE = /<(?:a?:\w+:|[@#][!&]?)\d+>/g;
/** An image file, as its name and size. */
const IMAGE = /\.(?:png|jpe?g|gif|webp|avif|heic|heif|bmp)(?::\d+)?$/i;
/** Members past this point get a discount on everyday and supporting rules. */
export const isLongTime = (joinedAt: number | null, at: number) => joinedAt !== null && at - joinedAt >= 180 * DAY;

function newness(joinedAt: number | null, accountCreatedAt: number, at: number) {
  const days = joinedAt === null ? Infinity : (at - joinedAt) / DAY;
  return (days < 1 ? 1.6 : days < 7 ? 1.4 : days < 30 ? 1.2 : 1) + (at - accountCreatedAt < 30 * DAY ? 0.2 : 0);
}

/** Matches a whole word or phrase. Symbols and emoji can touch a word. So can Chinese, Japanese and Korean, where words aren't always split by spaces. */
function phrase(value: string) {
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const anywhere = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(value);
  const before = !anywhere && /^[\p{L}\p{N}]/u.test(value) ? '(?<![\\p{L}\\p{N}])' : '';
  const after = !anywhere && /[\p{L}\p{N}]$/u.test(value) ? '(?![\\p{L}\\p{N}])' : '';
  return new RegExp(before + escaped + after, 'gu');
}

/** Scores one message. No Discord or database access, so the same input always gives the same answer. */
export function score(message: ScoreInput, rules: Rules = DEFAULT_RULES): Score {
  const { text, disguised } = cleanText(message.text);
  const links = checkLinks(message.text, rules.goodSites);
  const hasLink = /https?:\/\//i.test(message.text) || links.unknown;
  const reasons: Reason[] = [];
  let level: Level | 'none' = 'none';

  const automatic = (rule: AutomaticRule, ruleLevel: Level) => {
    reasons.push({ rule, level: ruleLevel });
    if (isHigher(ruleLevel, level)) level = ruleLevel;
  };
  const matched = rules.harmful.filter(({ value }) => text.includes(value) && phrase(value).test(text)).map(word => word.level);
  if (matched.length) automatic('harmful_word', matched.reduce((a, b) => (isHigher(b, a) ? b : a)));
  if (links.fakeSite) automatic('fake_site', 'high');
  if (links.mismatch) automatic('link_mismatch', 'high');

  /** Adds a rule's points when it applies, and returns them. */
  const add = (rule: PointRule, applies: boolean) => {
    const points = applies ? rules.points[rule] : 0;
    if (points > 0) reasons.push({ rule, points });
    return points;
  };
  // Blanked in the original text, so that hiding one phrase can't change what another one matches.
  const letters = text.split('');
  for (const safe of [...rules.safePhrases.filter(value => text.includes(value)).map(phrase), PATTERNS.safe]) for (const { index, 0: found } of text.matchAll(safe)) letters.fill(' ', index, index + found.length);
  const words = letters.join('');
  const giving = PATTERNS.giveaway.test(words);
  const pricey = giving && PATTERNS.pricey.test(words);

  const everyday = add('giveaway', giving && !pricey) + add('selling', PATTERNS.selling.test(words));
  let core = add('pricey_giveaway', pricey) + add('money_bait', PATTERNS.money.test(words)) + add('unknown_link', links.unknown) + add('disguised', disguised);
  if (!message.trusted) {
    const canRepeat = text.replace(DISCORD_CODE, '').length >= MIN_REPEAT_LENGTH || hasLink || message.attachments.length > 0;
    const many = message.channels >= 3 || message.copiesInChannel >= 3;
    core += add('repeat_many', canRepeat && many) + add('repeat_two', canRepeat && !many && message.channels === 2);
    core += add('mass_ping', message.pingsEveryone || message.pings >= 5);
  }
  core += add('new_member_image', !text && message.attachments.some(file => IMAGE.test(file)) && message.joinedAt !== null && message.at - message.joinedAt < 7 * DAY);

  let supporting = 0;
  if (core + everyday > 0) {
    const offPlatform = PATTERNS.offPlatform.test(words);
    supporting = add('off_platform', offPlatform) + add('asks_dm', !offPlatform && PATTERNS.asksDm.test(words)) + add('pressure', PATTERNS.pressure.test(words));
  }

  const discount = isLongTime(message.joinedAt, message.at) ? 0.6 : 1;
  const total = Math.round((core + (everyday + supporting) * discount) * newness(message.joinedAt, message.accountCreatedAt, message.at));
  const byPoints = total >= 75 ? 'high' : total >= 45 ? 'medium' : total >= 25 ? 'low' : 'none';
  return { level: isHigher(byPoints, level) ? byPoints : level, score: total, reasons };
}
