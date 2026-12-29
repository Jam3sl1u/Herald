import { domainToUnicode } from 'node:url';
import { cleanText } from './clean.js';
import { KNOWN_GOOD_SITES, LINK_SHORTENERS, OFFICIAL_SITES } from './rules.js';

export type LinkReport = {
  /** Imitates Discord, Nitro or Steam. */
  fakeSite: boolean;
  /** Shows one site but goes to another. */
  mismatch: boolean;
  /** Goes to a site on no list, or invites people to a server. */
  unknown: boolean;
};

/** True when `site` is one of `list` or a subdomain of one. */
const isUnder = (site: string, list: readonly string[]) => list.some(entry => site === entry || site.endsWith(`.${entry}`));

/** The site a link or a typed address points to, or null when it isn't one. */
export function siteFrom(input: string): string | null {
  const text = input.trim();
  if (!text || /\s/.test(text)) return null;
  try {
    const site = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`).hostname.replace(/^www\./, '').replace(/\.$/, '');
    // A name with a dot, or a bare address such as 1.2.3.4 or [2001:db8::1].
    return /^(?:[a-z0-9_-]+\.)*[a-z0-9-]+\.[a-z0-9-]{2,}$|^\d+(?:\.\d+){3}$|^\[[0-9a-f:.]+\]$/.test(site) ? site : null;
  } catch {
    return null;
  }
}
/** The site of a link inside a message, where a formatting mark such as ** can follow it directly. */
const siteOf = (link: string) => siteFrom(link) ?? siteFrom(link.split(/[*|~`…]|__/)[0].replace(/_$/, ''));

/** Edits needed to turn one word into the other, counting a swap of neighbors as one. */
function distance(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) rows[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
    }
  }
  return rows[a.length][b.length];
}

const nearly = (word: string, target: string, edits: number) => Math.abs(word.length - target.length) <= edits && distance(word, target) <= edits;

export function imitatesOfficialSite(site: string, goodSites: readonly string[] = []): boolean {
  if (isUnder(site, OFFICIAL_SITES) || isUnder(site, KNOWN_GOOD_SITES) || isUnder(site, goodSites)) return false;
  // International addresses arrive encoded. Decode them so accents and look-alikes can be undone.
  return cleanText(domainToUnicode(site)).text.split(/[._-]/).some(part => {
    const swapped = part.replace(/0/g, 'o').replace(/1/g, 'l').replace(/cl/g, 'd').replace(/rn/g, 'm').replace(/vv/g, 'w');
    return [part, swapped].some(word =>
      /discord|steamcommunity|nitro(?!gen|us)/.test(word) || nearly(word, 'discord', 1) || nearly(word, 'steamcommunity', 2));
  });
}

const LINK = /https?:\/\/(?:\[[0-9a-f:.]+\])?[^\s<>()[\]]*/gi;
const BARE_LINK = new RegExp(`(?<![\\w./@-])(?:${LINK_SHORTENERS.map(site => site.replace('.', '\\.')).join('|')})/[^\\s<>()[\\]]+`, 'gi');
const MASKED_LINK = /\[([^[\]]{1,300})\]\(<?(https?:\/\/[^\s)>]+)/gi;
// Without http or www, only common endings count, so that "Node.js", "notes.pdf" and "Mr.Kim" are not read as sites.
const ENDINGS = 'com|net|org|edu|gov|io|co|gg|app|dev|tv|info|biz|xyz|shop|store|online|site|club|link|live|gifts?|uk|ca|ru|be|ly|gd|gl';
const SITE_IN_LABEL = new RegExp(`(?<![\\w.-])(?:(?:https?://|www\\.)((?:[a-z0-9-]{1,63}\\.){1,5}[a-z]{2,24})|((?:[a-z0-9-]{1,63}\\.){1,5}(?:${ENDINGS})))(?![\\w-])`, 'i');

/** Checks every link in a message. Links are only read, never opened. */
export function checkLinks(text: string, goodSites: readonly string[] = []): LinkReport {
  const report: LinkReport = { fakeSite: false, mismatch: false, unknown: false };

  for (const [, label, target] of text.matchAll(MASKED_LINK)) {
    const [, address, name] = label.match(SITE_IN_LABEL) ?? [];
    const shown = (address ?? name)?.toLowerCase().replace(/^www\./, '');
    const site = siteOf(target);
    if (shown && site && !isUnder(site, [shown]) && !isUnder(shown, [site])) report.mismatch = true;
  }

  for (const [raw] of [...text.matchAll(LINK), ...text.matchAll(BARE_LINK)]) {
    const link = raw.replace(/[.,!?;:'"]+$/, '');
    const site = siteOf(link);
    if (!site) continue;
    // https://discord.com@evil.example goes to evil.example.
    if (/^https?:\/\/[^/?#]*\.[^/?#]*@/i.test(link)) report.mismatch = true;
    if (imitatesOfficialSite(site, goodSites)) report.fakeSite = true;
    const invite = site === 'discord.gg' || (isUnder(site, ['discord.com', 'discordapp.com']) && /^https?:\/\/[^/]+\/invite\//i.test(link));
    if (invite ? !isUnder('discord.gg', goodSites) : !isUnder(site, OFFICIAL_SITES) && !isUnder(site, KNOWN_GOOD_SITES) && !isUnder(site, goodSites)) report.unknown = true;
  }
  return report;
}
