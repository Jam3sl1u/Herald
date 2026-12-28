import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { cleanText } from '../src/clean.js';

describe('cleanText', () => {
  const cases: [name: string, raw: string, text: string, disguised: boolean][] = [
    ['lowercases and joins whitespace', '  Free \n\t MacBook ', 'free macbook', false],
    ['rejoins spaced-out words', 'f r e e MacBook', 'free macbook', true],
    ['rejoins words split by punctuation', 'F.R.E.E and n-i-t-r-o and g_i_f_t', 'free and nitro and gift', true],
    ['leaves short initials alone', 'U C I and A B', 'u c i and a b', false],
    ['removes hidden characters inside words', 'fr\u200Bee', 'free', true],
    ['removes a soft hyphen inside a word', 'nit\u00ADro', 'nitro', true],
    ['ignores hidden characters between words', 'free\u200B dinner', 'free dinner', false],
    ['converts Cyrillic look-alikes', 'macb\u043E\u043Ek', 'macbook', true],
    ['converts Greek look-alikes', 'fr\u03B5e', 'free', true],
    ['handles both disguises at once', 'fr\u200Bee macb\u043Eok', 'free macbook', true],
    ['keeps real Cyrillic words', 'привет мир', 'привет мир', false],
    ['reads stylized letters without calling them a disguise', '𝓯𝓻𝓮𝓮 ＭａｃＢｏｏｋ', 'free macbook', false],
    ['strips accents and stacked marks from Latin letters', 'fre\u0301e\u0302\u0303 café', 'free cafe', false],
    ['keeps a family emoji from counting as a disguise', 'photo 👨‍👩‍👧‍👦', 'photo 👨👩👧👦', false],
    ['keeps Korean text intact', '주일 예배 라이드 필요해요', '주일 예배 라이드 필요해요', false],
    ['keeps Chinese text intact', '免费午餐', '免费午餐', false],
    ['handles an empty message', '', '', false],
  ];
  for (const [name, raw, text, disguised] of cases) {
    test(name, () => assert.deepEqual(cleanText(raw), { text, disguised }));
  }

  test('stays fast on a long hostile message', () => {
    const started = performance.now();
    for (const raw of ['f '.repeat(2000), 'a\u200B'.repeat(2000), 'о'.repeat(3999) + 'a', 'e\u0301'.repeat(2000)]) cleanText(raw);
    assert.ok(performance.now() - started < 500);
  });
});
