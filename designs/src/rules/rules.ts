/** Sites run by Discord and Steam. Anything that only looks like these is treated as fake. */
export const OFFICIAL_SITES = [
  'discord.com', 'discord.gg', 'discordapp.com', 'discordapp.net', 'discord.new', 'discord.gift', 'discord.gifts', 'discord.media', 'discordstatus.com',
  'steamcommunity.com', 'steampowered.com',
] as const;

/** Common sites that are fine to link. Admins can add more in Discord. */
export const KNOWN_GOOD_SITES = [
  'google.com', 'youtube.com', 'youtu.be', 'instagram.com', 'facebook.com', 'spotify.com', 'apple.com', 'zoom.us', 'wikipedia.org', 'tenor.com', 'giphy.com',
  'bible.com', 'biblegateway.com', 'partiful.com', 'eventbrite.com', 'discordjs.guide', 'discord.js.org',
] as const;

/** Sites people often type without https://, where the short address hides the real one. */
export const LINK_SHORTENERS = ['discord.gg', 'bit.ly', 'tinyurl.com', 't.co', 'is.gd', 'cutt.ly', 'rb.gy', 'goo.gl'] as const;

/** Starting points for each rule. Admins can change them in Discord. */
export const DEFAULT_POINTS = {
  repeat_many: 45,
  pricey_giveaway: 40,
  money_bait: 30,
  unknown_link: 25,
  new_member_image: 25,
  repeat_two: 20,
  mass_ping: 20,
  disguised: 20,
  giveaway: 25,
  selling: 20,
  off_platform: 25,
  asks_dm: 15,
  pressure: 10,
};
export type PointRule = keyof typeof DEFAULT_POINTS;
export type AutomaticRule = 'fake_site' | 'link_mismatch' | 'harmful_word';
export type RuleName = PointRule | AutomaticRule;

/** How each rule reads in an alert. */
export const RULE_LABELS: Record<RuleName, string> = {
  fake_site: 'link imitates Discord, Nitro or Steam',
  link_mismatch: 'link hides where it goes',
  harmful_word: 'word on the harmful list',
  repeat_many: 'same message posted 3+ times',
  pricey_giveaway: 'pricey item for free',
  money_bait: 'money bait',
  unknown_link: 'unknown link',
  new_member_image: 'image with no text from a new member',
  repeat_two: 'same message in 2 channels',
  mass_ping: 'pings many people',
  disguised: 'disguised wording',
  giveaway: 'giving something away',
  selling: 'selling something',
  off_platform: 'moves people to text, email or another app',
  asks_dm: 'asks for a DM',
  pressure: 'pressure to act fast',
};

const PRICEY = 'macbook|iphone|ipad|ps5|playstation|xbox|airpods|laptop|camera|(?:concert|festival|game) tickets?|nitro|rolex|gift ?cards?|piano';

/** Wording for each rule. Patterns run on cleaned, lowercase text with safe phrases removed. */
export const PATTERNS = {
  safe: /\bfree (?:food|dinner|lunch|breakfast|pizza|boba|coffee|snacks?|rides?|parking|admission|entry|seats?|time)\b|\bfeel free\b|\b(?:are|r) (?:you|u|we|yall|y'all) free\b|(?<!\bfor )\bfree (?:on|this|tonight|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|after|at|to(?! (?:an? )?(?:good|loving|new) home| (?:who|any)))\b|\bfree in christ\b/g,
  giveaway: new RegExp(`\\bgiving (?:it |them |this |these )?(?:away|out)\\b|\\bgive ?away\\b|\\bfor free\\b|\\bfree\\b.*\\b(?:${PRICEY})s?\\b|\\b(?:${PRICEY})s? (?:is |are |all |totally |completely )?free\\b`),
  pricey: new RegExp(`\\b(?:${PRICEY})s?\\b`),
  selling: /\bselling\b|\bfor sale\b|\bwts\b|\$ ?\d+ ?(?:obo|each)\b|\bbuy my\b/,
  money: /\bgift ?cards?\b|\bcrypto|\bbitcoin\b|\bbtc\b|\binvest(?:ing|ments?|ors?)?\b|\bcash ?app\b|\$ ?\d[\d,]* ?(?:\/|per|an?|every) ?(?:day|week|wk|hr|hour|month)\b|\bdouble your\b|\bpassive income\b|\b(?:instant|quick|fast|personal|need a) loans?\b|\bloans? (?:available|approved|offer)/,
  offPlatform: /\bwhats ?app\b|\btelegram\b|\btext me\b|\bcall me\b|\b(?:your|ur) (?:phone )?number\b|(?:\b\d{3}[-. ]|\(\d{3}\) ?)\d{3}[-. ]\d{4}\b|\b[\w.+-]{1,64}@[\w-]{1,63}\.\w{2,}/,
  asksDm: /\bdm\b|\b(?:message|inbox|pm) me\b/,
  pressure: /\bfirst come\b|\bfirst \d+\b|\bhurry\b|\bonly today\b|\btoday only\b|\blimited\b|\basap\b|\blast chance\b/,
};
