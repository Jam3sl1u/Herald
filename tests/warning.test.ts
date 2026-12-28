import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Alert } from '../src/store.js';
import { warningText } from '../src/warning.js';

const alert = (reasons: Alert['reasons'], score = 0) => ({ reasons, score, flaggedBy: null });

test('a scam warning names the server and every channel, and mentions a stolen account', () => {
  const text = warningText(alert([{ rule: 'money_bait', points: 30 }], 55), 'Test Church', ['rides', 'drivers', 'general']);
  assert.match(text, /\*\*Test Church\*\*/);
  assert.match(text, /\*\*#rides\*\*, \*\*#drivers\*\* and \*\*#general\*\*/);
  assert.match(text, /looked like a scam or spam/);
  assert.match(text, /two-factor/);
  assert.doesNotMatch(text, /https?:/);
});
test('a harmful-word warning talks about language instead', () => {
  const text = warningText(alert([{ rule: 'harmful_word', level: 'high' }, { rule: 'pressure', points: 10 }], 10), 'Test Church', ['rides']);
  assert.match(text, /broke our language guidelines/);
  assert.doesNotMatch(text, /two-factor|scam/);
});
test('a message staff picked themselves is not called a scam, unless it looks like one', () => {
  assert.match(warningText({ ...alert([]), flaggedBy: 'x' }, 'X', ['a']), /broke the server's rules/);
  assert.match(warningText({ ...alert([], 30), flaggedBy: 'x' }, 'X', ['a']), /scam/);
  assert.match(warningText({ ...alert([{ rule: 'fake_site', level: 'high' }]), flaggedBy: 'x' }, 'X', ['a']), /scam/);
});
test('a message with a harmful word that is also a scam gets the scam warning', () => {
  assert.match(warningText(alert([{ rule: 'harmful_word', level: 'high' }], 60), 'X', ['a']), /scam/);
  assert.match(warningText(alert([{ rule: 'harmful_word', level: 'low' }, { rule: 'fake_site', level: 'high' }]), 'X', ['a']), /scam/);
});
