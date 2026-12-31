import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SetupError, describeError } from '../src/log.js';

test('keeps numeric Discord codes and HTTP statuses', () => {
  assert.equal(describeError(Object.assign(new Error('Unknown Message'), { code: 10008, status: 404 })), 'code 10008, HTTP 404');
});

test('keeps short error codes such as ECONNREFUSED', () => {
  assert.equal(describeError(Object.assign(new Error('x'), { code: 'ECONNREFUSED' })), 'code ECONNREFUSED');
});

test('never repeats message text, tokens, URLs or IDs from an error', () => {
  const secret = 'MTIzNDU2.token.secret';
  const error = Object.assign(new Error(`failed https://api.telegram.org/bot${secret}/sendMessage for sam 123456789012345678`), {
    code: `bad ${secret}`, status: secret, url: secret, requestBody: { json: { content: 'private words' } },
  });
  assert.equal(describeError(error), 'unknown error');
});

test('shows our own setup messages as written', () => {
  assert.equal(describeError(new SetupError('Missing environment variable: X')), 'Missing environment variable: X');
});

for (const value of [undefined, null, 'a string with a secret', 42]) {
  test(`handles a thrown ${JSON.stringify(value)}`, () => assert.equal(describeError(value), 'unknown error'));
}
