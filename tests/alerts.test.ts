import assert from 'node:assert/strict';
import { test } from 'node:test';
import { codeBox, timeInServer } from '../src/alerts.js';

const DAY = 86_400_000;
test('describes time in the server', () => {
  const cases: [number, string][] = [[0.2, 'less than a day'], [1, '1 day'], [29.9, '29 days'], [30, '1 mo'], [60, '2 mo'], [364, '11 mo'], [365, '1 yr'], [699, '1 yr 11 mo'], [800, '2 yr 2 mo']];
  for (const [days, expected] of cases) assert.equal(timeInServer(0, days * DAY), expected);
});
test('copes with a join date just after the message', () => assert.equal(timeInServer(1000, 0), 'less than a day'));

test('boxes text so it cannot escape', () => {
  assert.equal(codeBox('hello'), '```\nhello\n```');
  for (const tricky of ['```', '`````', 'a```', '```js\nx```', '`']) assert.equal(codeBox(tricky).match(/```/g)!.length, 2, tricky);
});
test('shortens long text without splitting an emoji', () => {
  const boxed = codeBox('😀'.repeat(3000));
  assert.ok(boxed.length < 2100 && boxed.includes('…'));
  assert.ok(boxed.isWellFormed());
});
test('limits the length after escaping', () => assert.ok(codeBox('`'.repeat(4000)).length < 2100));
