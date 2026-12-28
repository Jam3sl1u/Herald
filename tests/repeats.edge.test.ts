import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { REPEAT_WINDOW_MS, RepeatTracker, type Copy } from '../src/repeats.js';
import { manyTimes } from './random.js';

const MINUTE = 60_000;

describe('compared with the simplest possible version', () => {
  type Saved = Copy & { key: string };
  test('gives the same answer for thousands of random posts, edits and late arrivals', () => manyTimes(150, random => {
    const tracker = new RepeatTracker();
    const all = new Map<string, Saved>();
    let now = 1_700_000_000_000;
    for (let i = 0; i < 80; i++) {
      now += random.pick([0, 1, 5_000, MINUTE, 3 * MINUTE, 10 * MINUTE]);
      const edited = all.size > 0 && random.chance(0.2) ? random.pick([...all.values()]) : null;
      const author = random.pick(['ann', 'ben']), print = random.pick(['x', 'y']);
      const copy = edited && now - edited.at < REPEAT_WINDOW_MS ? { messageId: edited.messageId, channelId: edited.channelId, at: edited.at } : { messageId: `m${i}`, channelId: random.pick(['1', '2', '3']), at: now };
      all.set(copy.messageId, { ...copy, key: `${author}:${print}` });
      const expected = [...all.values()].filter(other => other.key === `${author}:${print}` && Math.abs(other.at - copy.at) <= REPEAT_WINDOW_MS);
      const result = tracker.record(author, print, copy);
      const found = new Set(result.copies.map(c => c.messageId));
      // Copies over 10 minutes old may already be forgotten, which matters only when an older message is edited.
      for (const other of expected) if (now - other.at <= REPEAT_WINDOW_MS) assert.ok(found.has(other.messageId), `missed ${other.messageId}`);
      assert.ok(result.copies.every(c => expected.some(other => other.messageId === c.messageId)), 'counted a copy that is not one');
      if (copy.at === now) assert.equal(found.size, expected.length);
      assert.equal(result.channels, new Set(result.copies.map(c => c.channelId)).size);
      assert.equal(result.copiesInChannel, result.copies.filter(c => c.channelId === copy.channelId).length);
      assert.deepEqual(result.copies.map(c => c.at), result.copies.map(c => c.at).sort((a, b) => a - b), 'oldest first');
    }
  }));
});

describe('a flood', () => {
  test('of 5,000 copies from one person is counted correctly', () => {
    const tracker = new RepeatTracker();
    let last;
    for (let i = 0; i < 5000; i++) last = tracker.record('sam', 'x', { messageId: String(i), channelId: String(i % 40), at: 1_000_000 + i });
    assert.deepEqual([last!.channels, last!.copiesInChannel, last!.copies.length], [40, 125, 5000]);
  });
  test('of 50,000 different messages is forgotten once it is over', () => {
    const tracker = new RepeatTracker();
    const started = performance.now();
    for (let i = 0; i < 50_000; i++) tracker.record(`p${i % 500}`, `t${i}`, { messageId: String(i), channelId: '1', at: 1_000_000 + i });
    assert.equal(tracker.size, 50_000);
    tracker.record('sam', 'x', { messageId: 'later', channelId: '1', at: 1_050_000 + 11 * MINUTE });
    assert.equal(tracker.size, 1);
    assert.ok(performance.now() - started < 2000, `${Math.round(performance.now() - started)} ms`);
  });
  test('that never stops keeps memory at 10 minutes of messages', () => {
    const tracker = new RepeatTracker();
    let most = 0;
    for (let i = 0; i < 20_000; i++) {
      tracker.record('sam', String(i), { messageId: String(i), channelId: '1', at: 1_000_000 + i * 1000 });
      most = Math.max(most, tracker.size);
    }
    assert.ok(most <= 11 * 60 + 2, `kept ${most}`);
  });
});

describe('unusual cases', () => {
  const copy = (messageId: string, at = 0, channelId = '1'): Copy => ({ messageId, channelId, at });
  test('exactly 10 minutes still counts, a millisecond more does not', () => {
    for (const [gap, count] of [[REPEAT_WINDOW_MS, 2], [REPEAT_WINDOW_MS + 1, 1]] as const) {
      const tracker = new RepeatTracker();
      tracker.record('sam', 'x', copy('a', 5));
      assert.equal(tracker.record('sam', 'x', copy('b', 5 + gap)).copies.length, count);
    }
  });
  test('editing a message to and fro leaves one copy', () => {
    const tracker = new RepeatTracker();
    for (const print of ['x', 'y', 'x', 'y', 'x']) tracker.record('sam', print, copy('a'));
    assert.equal(tracker.size, 1);
    assert.equal(tracker.record('sam', 'y', copy('b')).copies.length, 1);
    assert.equal(tracker.record('sam', 'x', copy('c')).copies.length, 2);
  });
  test('changing the answer does not change what is remembered', () => {
    const tracker = new RepeatTracker();
    tracker.record('sam', 'x', copy('a')).copies.length = 0;
    assert.equal(tracker.record('sam', 'x', copy('b')).copies.length, 2);
  });
  test('a message from the past, as after downtime, does not wipe newer ones', () => {
    const tracker = new RepeatTracker();
    tracker.record('sam', 'x', copy('new', 60 * MINUTE));
    tracker.record('sam', 'x', copy('old', 0));
    assert.equal(tracker.record('sam', 'x', copy('newer', 61 * MINUTE, '2')).channels, 2);
  });
});
