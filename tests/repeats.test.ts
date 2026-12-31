import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RepeatTracker, type Copy } from '../src/repeats.js';

const MINUTE = 60_000;
const START = Date.UTC(2026, 11, 28);
const copy = (messageId: string, channelId = 'rides', at = START): Copy => ({ messageId, channelId, at });

test('counts four channels', () => {
  const tracker = new RepeatTracker();
  for (const channel of ['a', 'b', 'c']) tracker.record('sam', 'hash', copy(channel, channel));
  const result = tracker.record('sam', 'hash', copy('d', 'd', START + 1));
  assert.equal(result.channels, 4);
  assert.equal(result.copiesInChannel, 1);
  assert.deepEqual(result.copies.map(c => c.messageId), ['a', 'b', 'c', 'd']);
});

test('counts three copies in one channel', () => {
  const tracker = new RepeatTracker();
  tracker.record('sam', 'hash', copy('1'));
  tracker.record('sam', 'hash', copy('2'));
  const result = tracker.record('sam', 'hash', copy('3'));
  assert.deepEqual([result.channels, result.copiesInChannel], [1, 3]);
});

test('counts posts exactly 10 minutes apart, but not later ones', () => {
  const tracker = new RepeatTracker();
  tracker.record('sam', 'hash', copy('1', 'a'));
  assert.equal(tracker.record('sam', 'hash', copy('2', 'b', START + 10 * MINUTE)).channels, 2);
  assert.equal(tracker.record('sam', 'hash', copy('3', 'c', START + 10 * MINUTE + 1)).channels, 2);
  assert.equal(tracker.record('sam', 'hash', copy('4', 'd', START + 40 * MINUTE)).channels, 1);
});

test('keeps people and messages apart', () => {
  const tracker = new RepeatTracker();
  tracker.record('sam', 'hash', copy('1', 'a'));
  assert.equal(tracker.record('alex', 'hash', copy('2', 'b')).channels, 1);
  assert.equal(tracker.record('sam', 'other', copy('3', 'c')).channels, 1);
});

test('counts the same message once', () => {
  const tracker = new RepeatTracker();
  tracker.record('sam', 'hash', copy('1'));
  assert.equal(tracker.record('sam', 'hash', copy('1')).copiesInChannel, 1);
});

test('moves an edited message to its new text', () => {
  const tracker = new RepeatTracker();
  tracker.record('sam', 'before', copy('1', 'a'));
  tracker.record('sam', 'after', copy('2', 'b'));
  assert.equal(tracker.record('sam', 'after', copy('1', 'a', START + MINUTE)).channels, 2);
  assert.equal(tracker.record('sam', 'before', copy('3', 'c')).channels, 1);
});

test('gives the same answer when messages arrive late, as after downtime', () => {
  const tracker = new RepeatTracker();
  const yesterday = START - 20 * 60 * MINUTE;
  tracker.record('sam', 'hash', copy('1', 'a', yesterday));
  assert.equal(tracker.record('sam', 'hash', copy('2', 'b', yesterday + MINUTE)).channels, 2);
});

test('forgets old messages, so memory does not grow', () => {
  const tracker = new RepeatTracker();
  for (let i = 0; i < 5_000; i++) tracker.record(`member-${i}`, 'hash', copy(`m${i}`, 'a', START + i * 1_000));
  assert.ok(tracker.size <= 700, `still holds ${tracker.size}`);
  assert.ok(tracker.size >= 600, 'dropped messages from the last 10 minutes');
});
