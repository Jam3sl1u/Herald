import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { cleanText, fingerprint } from '../src/clean.js';
import { manyTimes } from './random.js';

const clean = (text: string) => cleanText(text).text;

describe('ways of hiding "free nitro"', () => {
  const disguises: Record<string, string> = {
    'capital letters': 'FREE NITRO', 'full-width letters': 'ｆｒｅｅ ｎｉｔｒｏ', 'bold math letters': '𝐟𝐫𝐞𝐞 𝐧𝐢𝐭𝐫𝐨', 'script letters': '𝓯𝓻𝓮𝓮 𝓷𝓲𝓽𝓻𝓸', 'circled letters': 'ⓕⓡⓔⓔ ⓝⓘⓣⓡⓞ',
    'accents': 'frée nítrö', 'stacked accents': 'f\u0301\u0302r\u0303e\u0304\u0305e n\u0301itro', 'Cyrillic look-alikes': 'frее nitrо', 'Greek look-alikes': 'frεε nιtrο',
    'a zero-width space': 'fr\u200bee ni\u200btro', 'a soft hyphen': 'fr\u00adee nitro', 'a word joiner': 'free ni\u2060tro', 'a reversed-text mark': '\u202efree nitro', 'a byte-order mark': '\ufefffree nitro',
    'odd spaces': 'free\u00a0\u2003\u3000nitro', 'line breaks': 'free\n\n\r\n\tnitro', 'spaced letters': 'f r e e n i t r o'.replace('e n', 'e  n'), 'dotted letters': 'f.r.e.e n.i.t.r.o', 'mixed separators': 'f_r-e*e n-i_t*r-o', 'a dotless i': 'free nıtro', 'a Turkish capital': 'FREE NİTRO',
  };
  for (const [name, text] of Object.entries(disguises)) test(name, () => assert.equal(clean(text), 'free nitro'));
});

describe('Greek capitals that only look Latin as capitals', () => {
  for (const [text, expected] of [['FREE ΝITRO', 'free nitro'], ['ΜACBOOK', 'macbook'], ['CΗEAP', 'cheap'], ['PRIΖE', 'prize'], ['MONEΥ', 'money'], ['frεε ΝΙTRΟ', 'free nitro']]) {
    test(text, () => assert.deepEqual(cleanText(text), { text: expected, disguised: true }));
  }
});

describe('two disguises at once', () => {
  const FREE = { text: 'free', disguised: true };
  for (const [name, text, expected] of [
    ['a look-alike in a spaced word', 'f r \u0435 e', FREE], ['a look-alike in a dotted word', 'F.R.\u0395.E', FREE], ['a Greek capital in a spaced word', 'Ν I T R O', { text: 'nitro', disguised: true }],
    ['an accent on a look-alike', 'fr\u0435\u0301e', FREE], ['a ready-made accented look-alike', 'frёe', FREE], ['an accented look-alike in a spaced word', 'f r ё e', FREE],
    ['a hidden character before an accent', 'fre\u200b\u0301e', FREE], ['a hidden character after an accent', 'fre\u0301\u200be', FREE], ['a hidden character in a spaced word', 'f\u200b r e e', FREE],
    ['letters with two spaces between them', 'f  r  e  e', FREE], ['one letter on each line', 'f\nr\ne\ne', FREE],
  ] as const) test(name, () => assert.deepEqual(cleanText(text), expected));
});

describe('what counts as a disguise', () => {
  for (const [text, disguised] of [
    ['fr\u200bee', true], ['frее', true], ['f r e e', true], ['f.r.e.e', true],
    ['Привет, как дела', false], ['Καλημέρα', false], ['안녕하세요', false], ['你好', false], ['مرحبا', false], ['שלום', false], ['สวัสดี', false], ['नमस्ते', false],
    ['👨‍👩‍👧 family', false], ['🏳️‍🌈', false], ['می‌خواهم', false], ['café naïve', false], ['U.S.A', false], ['a b c', false], ['I a m', false], ['x', false], ['', false], ['iPhone и MacBook', false], ['1 2 3 4 5', false],
    ['a 10kΩ resistor', false], ['10µF', false], ['5μm', false], ['ΔH', false], ['πr^2', false], ['а в с е', false], ['α β ε ι', false], ['й ё', false],
  ] as const) test(`${JSON.stringify(text)} is ${disguised ? '' : 'not '}a disguise`, () => assert.equal(cleanText(text).disguised, disguised));
});

describe('other languages keep their letters', () => {
  for (const text of ['привет как дела', 'мой ёж', 'а в с е', 'καλημέρα', 'α β ε ι', 'नमस्ते', 'สวัสดี', '안녕하세요', '你好世界', 'مرحبا', 'שלום']) test(text, () => assert.equal(clean(text), text));
});

describe('any text at all', () => {
  test('gives tidy lowercase text, and the same answer every time', () => manyTimes(3000, random => {
    const raw = random.text(80);
    const { text, disguised } = cleanText(raw);
    assert.equal(typeof disguised, 'boolean');
    assert.equal(text, text.trim());
    assert.doesNotMatch(text, /\s\s|[\n\t\u00a0]/);
    assert.doesNotMatch(text, /[A-Z]|\p{Cf}/u);
    assert.deepEqual(cleanText(raw), { text, disguised });
  }));
  test('changes nothing when cleaned a second time', () => manyTimes(6000, random => {
    const tricky = Array.from({ length: random.int(1, 25) }, () => random.pick([...'freE nItro ΝΜΗΖΥεοιеосёйμΩπı._-', ' ', '  ', '\n', '\u200b', '\u0301', 'İ'])).join('');
    for (const raw of [tricky, random.text(80)]) {
      const { text } = cleanText(raw);
      assert.equal(clean(text), text, JSON.stringify(raw));
    }
  }));
  test('hidden characters never change a word made of plain letters', () => manyTimes(1000, random => {
    const word = Array.from({ length: random.int(2, 12) }, () => random.pick([...'abcdefghijklmnopqrstuvwxyz'])).join('');
    const hidden = [...word].join(random.pick(['\u200b', '\u200c', '\u200d', '\u2060', '\ufeff', '\u00ad', '\u200e']));
    assert.deepEqual(cleanText(hidden), { text: word, disguised: true });
  }));
  test('always gives a fingerprint of the same shape', () => manyTimes(500, random => {
    const files = Array.from({ length: random.int(0, 3) }, () => random.text(10));
    assert.match(fingerprint(random.text(), files), /^[0-9a-f]{64}$/);
  }));
});

describe('fingerprint', () => {
  test('is the same however a repeat is dressed up', () => {
    const plain = fingerprint('Free MacBook, text me!', []);
    for (const copy of ['free macbook text me', '🎉 FREE   MACBOOK 🎉 text me!!!', 'f r e e macbook, text me', 'frее macbook text me', '**free** _macbook_ ~~text~~ me', 'free\nmacbook\ntext me']) assert.equal(fingerprint(copy, []), plain, copy);
  });
  test('tells apart messages that only share some words', () => {
    const texts = ['free macbook text me', 'free macbook', 'text me free macbook', 'free macbooks text me', 'free macbook text me 2', '中文 free macbook text me'];
    assert.equal(new Set(texts.map(text => fingerprint(text, []))).size, texts.length);
  });
  test('does not change the list of files it is given', () => {
    const files = ['b', 'a'];
    fingerprint('', files);
    assert.deepEqual(files, ['b', 'a']);
  });
  test('cannot be confused by a file name containing quotes or commas', () => assert.notEqual(fingerprint('', ['a","b']), fingerprint('', ['a', 'b'])));
});

describe('stays fast on long hostile text', () => {
  for (const [name, text] of Object.entries({
    'spaced letters': 'a '.repeat(2000), 'dots': 'a.'.repeat(2000), 'almost spaced': 'a b c dd '.repeat(450), 'accents': 'e' + '\u0301'.repeat(3999), 'hidden characters': 'a' + '\u200b'.repeat(3998) + 'b',
    'hidden runs': ('a' + '\u200b'.repeat(9)).repeat(400), 'one long mixed word': 'аa'.repeat(2000), 'symbols': '._*-'.repeat(1000), 'characters that expand': 'ﷺ'.repeat(4000),
  })) test(name, () => {
    const started = performance.now();
    cleanText(text);
    fingerprint(text, []);
    assert.ok(performance.now() - started < 150, `${Math.round(performance.now() - started)} ms`);
  });
});
