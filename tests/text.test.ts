import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pages } from '../src/text.js';

test('keeps short lists on one page', () => assert.deepEqual(pages(['a', 'b']), ['a\nb']));
test('splits between lines', () => assert.deepEqual(pages(['aaaa', 'bbbb', 'cc'], 9), ['aaaa\nbbbb', 'cc']));
test('splits a line that is too long on its own', () => assert.deepEqual(pages(['aaaaaa', 'b'], 4), ['aaaa', 'aa\nb']));
test('gives no pages for no lines', () => assert.deepEqual(pages([]), []));
test('never exceeds the limit or loses text', () => {
  const lines = Array.from({ length: 300 }, (_, i) => 'x'.repeat(i));
  const result = pages(lines, 100);
  assert.ok(result.every(page => page.length <= 100));
  assert.equal(result.join('').replace(/\n/g, '').length, lines.join('').length);
});
