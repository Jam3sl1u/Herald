import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { domainToASCII } from 'node:url';
import { checkLinks, imitatesOfficialSite, siteFrom } from '../src/links.js';
import { KNOWN_GOOD_SITES, LINK_SHORTENERS, OFFICIAL_SITES } from '../src/rules.js';
import { manyTimes } from './random.js';

const none = { fakeSite: false, mismatch: false, unknown: false };
const report = (text: string, good: string[] = []) => checkLinks(text, good);

describe('fake sites', () => {
  for (const link of [
    'https://dlscord-gift.com/x', 'https://discord-nitro.gift', 'https://discorcl.com', 'https://disc0rd.com/nitro', 'https://dіscord.com/x', 'https://discörd.com', `https://${domainToASCII('dіscord.com')}`,
    'https://discord.com.evil.example/login', 'https://login.discord.com-verify.example', 'https://discord.gg.evil.example', 'http://steamcomrnunity.com/id/x', 'https://stearncommunlty.com', 'https://steamcommunity.com.ru',
    'HTTPS://DISCORD-GIFTS.COM', 'https://dlscord-gift.com:8443/x', 'https://dlscord-gift.com./x', 'https://www.dlscord-gift.com', 'https://a.b.c.discord-app.example/x', 'https://free-nitro.example', '<https://dlscord-gift.com/x>',
    '||https://dlscord-gift.com/x||', '**https://dlscord-gift.com/x**', '>>> look https://dlscord-gift.com/x', 'https://dls\u200bcord-gift.com/x', 'https://dlscord-gift。com/x', 'read this:https://dlscord-gift.com/x!!!',
  ]) test(link, () => assert.equal(report(link).fakeSite, true));

  test('one bad link among many good ones is enough', () =>
    assert.equal(report(`${'https://google.com/a '.repeat(40)}https://dlscord-gift.com ${'https://youtu.be/b '.repeat(40)}`).fakeSite, true));
});

describe('Discord formatting around a link with no path', () => {
  for (const wrap of ['**X**', '*X*', '||X||', '~~X~~', '__X__', '_X_', '***X***', '`X`', 'X…', '**X**.', '||X||and more', '**X**text', '__X__text', '(**X**)', '> **X**']) {
    test(wrap, () => {
      assert.deepEqual(report(wrap.replace('X', 'https://dlscord-gift.com')), { ...none, fakeSite: true, unknown: true });
      assert.deepEqual(report(wrap.replace('X', 'https://google.com')), none);
      assert.equal(report(wrap.replace('X', 'https://my_site.evil.example')).unknown, true);
    });
  }
  test('inside a masked link', () => assert.equal(report('[discord.com](https://evil.example**)').mismatch, true));
  test('formatting marks before an @ do not hide the real site', () => {
    for (const mark of ['*', '|', '~', '_', '__']) assert.equal(report(`https://discord.com${mark}@dlscord-gift.com/x`).fakeSite, true, mark);
  });
});

describe('underscores in an address', () => {
  test('are checked like any other address', () => {
    assert.deepEqual(report('https://discord_gift.evil.example/x'), { ...none, fakeSite: true, unknown: true });
    assert.deepEqual(report('https://free_x.evil.example/x'), { ...none, unknown: true });
    assert.equal(report('https://free_dlscord.evil.example').fakeSite, true);
    assert.equal(report('[google.com](https://a_b.evil.example/x)').mismatch, true);
  });
  test('do not matter on a good site', () => assert.deepEqual(report('https://my_photos.google.com/x'), none));
});

describe('real sites are never called fake', () => {
  for (const site of [...OFFICIAL_SITES, ...KNOWN_GOOD_SITES, ...LINK_SHORTENERS]) {
    test(site, () => {
      for (const address of [site, `www.${site}`, `sub.domain.${site}`, `${site.toUpperCase()}`]) assert.equal(report(`https://${address}/page?q=1#x`).fakeSite, false, address);
    });
  }
  for (const site of ['nitrogen-ice.example', 'discover.com', 'record.com', 'disco.example', 'accord.example', 'concord.edu', 'steam.example', 'community.example', 'nitrous.example']) {
    test(site, () => assert.equal(imitatesOfficialSite(site), false));
  }
});

describe('links that hide where they go', () => {
  for (const text of [
    '[https://discord.com](https://evil.example)', '[discord.com/nitro](https://evil.example/x)', '[Google.com](http://evil.example)', '[click https://google.com now](https://evil.example)', '[www.google.com](<https://evil.example>)',
    'https://discord.com@evil.example/', 'https://discord.com:pass@evil.example', 'https://google.com%2Flogin@evil.example/x', '[google.com](https://google.com.evil.example)', '[google.com](http://1.2.3.4)', '[mychurch.org](https://evil.example)', '[youtu.be](https://evil.example)', '[bank.co.uk](https://evil.example)', '[https://photos.pictures/x](https://evil.example)', '[www.photos.pictures](https://evil.example)', '[google.com](http://[2001:db8::1]/x)',
  ]) test(text, () => assert.equal(report(text).mismatch, true));
  for (const text of [
    '[google.com](https://google.com/maps)', '[maps.google.com](https://google.com)', '[google.com](https://maps.google.com)', '[WWW.Google.com](https://google.com)', '[flyer.pdf](https://drive.google.com/x)', '[our photos.jpg](https://photos.google.com/x)',
    '[sign up here](https://google.com)', '[7.30 pm](https://google.com)', '[Mr. Kim](https://google.com/x)', '[Mr.Kim](https://google.com/x)', '[Node.js docs](https://nodejs.org)', '[README.md](https://github.com/x)', '[flyer.zip](https://drive.google.com/x)', '[photo.heic](https://google.com/x)', '[7.pm start](https://google.com/x)', '[](https://google.com)', 'https://google.com/maps/@34.05,-118.24,15z', 'https://youtube.com/@channel',
  ]) test(`${text} is honest`, () => assert.equal(report(text).mismatch, false));
});

describe('unknown links', () => {
  for (const text of [
    'https://example.com', 'http://example.com', 'bit.ly/abc', 'BIT.LY/abc', 'see tinyurl.com/x.', 'discord.gg/abc', 'https://discord.gg/abc', 'https://discord.com/invite/abc', 'https://discordapp.com/invite/abc', 'https://ptb.discord.com/invite/abc', 'https://www.discord.com/invite/abc',
    'http://93.184.216.34/login', 'http://1.2.3.4/x', 'http://0x5db8d822/', 'http://1572395042/login', 'http://[2001:db8::1]/x', 'https://example.com./x', 'https://пример.рф/x', 'https://例え.jp', 'https://a-very-new.xyz:99999999999999/x'.replace(':99999999999999', ':81'),
  ]) test(`${text} is unknown`, () => assert.equal(report(text).unknown, true));
  for (const text of ['no links here', 'bit.ly', 'rabbit.ly/x', 'me@bit.ly/x', 'https://', 'http://?', 'https://localhost/x', 'ftp://example.com', '7:30 at church.', 'and/or', 'https://google.com/x', 'https://sub.bible.com', 'https://discord.com/channels/1/2/3', 'https://discord.com/invitees', 'mailto:me@example.com', 'example.com']) {
    test(`${JSON.stringify(text)} is fine`, () => assert.deepEqual(report(text), none));
  }
  test('an approved site covers its subdomains but not its look-alikes', () => {
    const good = ['mychurch.org'];
    assert.deepEqual(['https://mychurch.org', 'https://give.mychurch.org/x', 'https://notmychurch.org', 'https://mychurch.org.evil.example', 'https://mychurch.com'].map(link => report(link, good).unknown), [false, false, true, true, true]);
  });
  test('approving discord.gg allows invites, however they are written', () => {
    for (const text of ['discord.gg/abc', 'https://discord.gg/abc', 'https://discord.com/invite/abc']) assert.deepEqual(report(text, ['discord.gg']), none, text);
  });
});

describe('siteFrom', () => {
  for (const [input, site] of [
    ['Example.COM', 'example.com'], ['https://user:pass@example.com:8080/a?b#c', 'example.com'], ['www.www.example.com', 'www.example.com'], ['  example.com  ', 'example.com'], ['example.com.', 'example.com'], ['1.2.3.4', '1.2.3.4'], ['http://[2001:DB8::1]/x', '[2001:db8::1]'], ['bücher.example', 'xn--bcher-kva.example'],
    ['example', null], ['', null], ['   ', null], ['two words.com', null], ['http://', null], ['.com', null], ['example..com', null], ['javascript:alert(1)', null], ['a_b.com', null], [`${'a'.repeat(64)}.com`, `${'a'.repeat(64)}.com`],
  ] as const) test(`${JSON.stringify(input)} gives ${site}`, () => assert.equal(siteFrom(input), site));
});

describe('any text at all', () => {
  const PIECES = ['https://', 'http://', 'discord', 'dlscord', '.com', '.gg', '/', '@', '[', '](', ')', '<', '>', ':', 'xn--', '%', '?', '#', 'bit.ly/', '.', '-', 'google.com', '\\', '//'];
  test('never throws, and answers the same way twice', () => manyTimes(3000, random => {
    const text = Array.from({ length: random.int(1, 14) }, () => (random.chance(0.8) ? random.pick(PIECES) : random.text(5))).join('');
    const result = report(text);
    for (const value of Object.values(result)) assert.equal(typeof value, 'boolean');
    assert.deepEqual(report(text), result);
    assert.equal(typeof imitatesOfficialSite(text), 'boolean');
    siteFrom(text);
  }));
  test('adding friendly words around a bad link never hides it', () => manyTimes(500, random => {
    const words = () => Array.from({ length: random.int(0, 8) }, () => random.pick(['hello', 'see', '7:30', 'pm.', '(hi)', '🎉', '"quote"', 'a/b', '*bold*'])).join(' ');
    assert.equal(report(`${words()} https://dlscord-gift.com/x ${words()}`).fakeSite, true);
  }));
});

describe('stays fast on long hostile text', () => {
  for (const [name, text] of Object.entries({
    'open brackets': '['.repeat(4000), 'half links': '[a]('.repeat(1000), 'nested labels': '[google.com'.repeat(360), 'dots': 'a.'.repeat(2000), 'a long site': `https://${'a.'.repeat(1990)}com`, 'a long name': `https://${'discord'.repeat(500)}.com`,
    'many links': 'https://a.bc '.repeat(300), 'at signs': `https://${'a@'.repeat(1990)}`, 'dashes': `https://${'-'.repeat(3900)}.com`, 'many sites in a label': `[${'a.bc '.repeat(59)}](https://evil.example)`.repeat(12),
  })) test(name, () => {
    const started = performance.now();
    checkLinks(text);
    assert.ok(performance.now() - started < 250, `${Math.round(performance.now() - started)} ms`);
  });
});
