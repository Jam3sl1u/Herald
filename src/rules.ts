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
