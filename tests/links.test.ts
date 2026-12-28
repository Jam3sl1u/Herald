import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { checkLinks, imitatesOfficialSite, siteFrom } from '../src/links.js';

describe('imitatesOfficialSite', () => {
  for (const site of ['dlscord-gift.com', 'discorcl.com', 'disc0rd.gg', 'discord-nitro.ru', 'steamcommunlty.com', 'steamcornmunity.com', 'discord.com.evil.ru', 'free-nitro.xyz', 'discrod.com', 'dicsord.gift', 'login.discordapp.co', new URL('https://dıscord.com').hostname, new URL('https://dіscord.com').hostname]) {
    test(`${site} is fake`, () => assert.equal(imitatesOfficialSite(site), true));
  }
  for (const site of ['discord.com', 'cdn.discordapp.com', 'discord.gg', 'discordjs.guide', 'discord.js.org', 'record.com', 'accord.org', 'store.steampowered.com', 'steamcommunity.com', 'google.com', 'district.org', 'nitrogen.org', 'mychurch.org']) {
    test(`${site} is not fake`, () => assert.equal(imitatesOfficialSite(site), false));
  }
  test('an admin can approve a site', () => assert.equal(imitatesOfficialSite('discord-church.org', ['discord-church.org']), false));
});

describe('checkLinks', () => {
  const none = { fakeSite: false, mismatch: false, unknown: false };
  const cases: [name: string, text: string, expected: Partial<typeof none>][] = [
    ['no links', 'see you Sunday', {}],
    ['a known-good site', 'https://youtu.be/abc', {}],
    ['a subdomain of a known-good site', 'https://docs.google.com/forms/x', {}],
    ['a look-alike of a known-good site', 'https://google.com.evil.example/x', { unknown: true }],
    ['a site ending in a known-good name', 'https://notgoogle.com', { unknown: true }],
    ['a shortened link', 'https://bit.ly/3xyz', { unknown: true }],
    ['a shortened link without https', 'go to bit.ly/3xyz now', { unknown: true }],
    ['a server invite', 'https://discord.gg/abc', { unknown: true }],
    ['a server invite without https', 'join discord.gg/abc', { unknown: true }],
    ['a long-form server invite', 'https://discord.com/invite/abc', { unknown: true }],
    ['a link to a Discord message', 'https://discord.com/channels/1/2/3', {}],
    ['a fake site', 'free https://dlscord-gift.com/x', { fakeSite: true, unknown: true }],
    ['a fake site in capitals', 'HTTPS://DLSCORD-GIFT.COM/x', { fakeSite: true, unknown: true }],
    ['a fake site hidden from previews', '<https://dlscord-gift.com/x>', { fakeSite: true, unknown: true }],
    ['a fake site with a login in the address', 'https://discord.com@evil.example/x', { mismatch: true, unknown: true }],
    ['a link showing a different site', '[https://discord.com/gift](https://evil.example/x)', { mismatch: true, unknown: true }],
    ['a link showing a different bare site', '[discord.com](https://evil.example/x)', { mismatch: true, unknown: true }],
    ['a link showing its own site', '[google.com](https://www.google.com/x)', {}],
    ['a link showing a parent of its site', '[google.com](https://docs.google.com/x)', {}],
    ['a link showing words', '[Sign up here](https://docs.google.com/forms/x)', {}],
    ['a link showing a file name', '[notes.pdf](https://docs.google.com/x)', {}],
    ['a link with a title', '[google.com](https://evil.example/x "hi")', { mismatch: true, unknown: true }],
    ['a malformed link', 'https://[bad and http:// and https://%', {}],
    ['a site name with no link', 'I use bit.ly a lot', {}],
    ['a trailing full stop', 'Watch https://youtu.be/abc.', {}],
  ];
  for (const [name, text, expected] of cases) {
    test(name, () => assert.deepEqual(checkLinks(text), { ...none, ...expected }));
  }
  test('an admin can add a known-good site', () => assert.deepEqual(checkLinks('https://www.mychurch.org/x', ['mychurch.org']), none));
  test('stays fast on a long hostile message', () => {
    const started = performance.now();
    for (const text of ['['.repeat(4000), '[a'.repeat(2000), 'https://a.'.repeat(400), 'a.'.repeat(2000) + '/']) checkLinks(text);
    assert.ok(performance.now() - started < 500);
  });
});

describe('siteFrom', () => {
  for (const [input, site] of [['https://www.MyChurch.org/give?x=1', 'mychurch.org'], ['mychurch.org', 'mychurch.org'], ['mychurch.org/events', 'mychurch.org'], ['sub.mychurch.org', 'sub.mychurch.org'], ['not a site', null], ['church', null], ['', null]] as const) {
    test(`${JSON.stringify(input)} gives ${site}`, () => assert.equal(siteFrom(input), site));
  }
});
