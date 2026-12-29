import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test, type TestContext } from 'node:test';
import Database from 'better-sqlite3';
import { DEFAULT_POINTS } from '../src/rules.js';
import { Store, type NewAlert } from '../src/store.js';

const NOW = Date.UTC(2026, 11, 28);
const MINUTE = 60_000;
const alert = (changes: Partial<NewAlert> = {}): NewAlert => ({
  authorId: 'sam', authorName: 'Sam', content: 'free macbook', fingerprint: 'hash', level: 'high', score: 90,
  reasons: [{ rule: 'selling', points: 20 }], joinedAt: NOW - 1000, createdAt: NOW, ...changes,
});
const copy = (messageId: string, channelId = 'rides', at = NOW) => ({ messageId, channelId, at });
const memory = () => new Store(':memory:');
function file(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'herald-'));
  t.after(() => rmSync(folder, { recursive: true }));
  return join(folder, 'herald.db');
}

describe('alerts', () => {
  test('saves an alert with its copies', () => {
    const store = memory();
    const saved = store.createAlert(alert(), [copy('1'), copy('2', 'drivers', NOW + 5)])!;
    assert.deepEqual(store.alert(saved.id), saved);
    assert.equal(saved.status, 'open');
    assert.equal(saved.highSince, NOW);
    assert.equal(saved.lastCopyAt, NOW + 5);
    assert.deepEqual(saved.reasons, [{ rule: 'selling', points: 20 }]);
    assert.deepEqual(store.copies(saved.id).map(c => [c.messageId, c.channelId, c.removedAt]), [['1', 'rides', null], ['2', 'drivers', null]]);
    assert.equal(store.alertForMessage('2')!.id, saved.id);
    assert.equal(store.alertForMessage('3'), null);
  });
  test('uses the copies\' own times, not when the alert was made', () => {
    const store = memory();
    const { id } = store.createAlert(alert(), [copy('1', 'rides', NOW - 60 * MINUTE)])!;
    assert.equal(store.alert(id)!.lastCopyAt, NOW - 60 * MINUTE);
  });
  test('lists alerts whose staff post is missing or out of date', () => {
    const store = memory();
    const high = store.createAlert(alert(), [copy('1')])!.id;
    const low = store.createAlert(alert({ level: 'low' }), [copy('2')])!.id;
    assert.deepEqual(store.unsynced(), [high]);
    store.posted(high, 'staff', 'post', 'high');
    assert.deepEqual(store.unsynced(), []);
    assert.deepEqual([store.alert(high)!.staffChannelId, store.alert(high)!.staffMessageId, store.alert(high)!.pingedLevel], ['staff', 'post', 'high']);
    store.claim(high, 'x');
    assert.deepEqual(store.unsynced(), [high]);
    store.synced(high, 'high');
    store.raise(low, { level: 'medium', score: 50, reasons: [] }, NOW);
    assert.deepEqual(store.unsynced(), [low]);
  });
  test('never puts one message in two alerts', () => {
    const store = memory();
    store.createAlert(alert(), [copy('1')]);
    assert.equal(store.createAlert(alert(), [copy('1')]), null);
    const second = store.createAlert(alert(), [copy('1'), copy('2')])!;
    assert.deepEqual(store.copies(second.id).map(c => c.messageId), ['2']);
  });
  test('adds copies once', () => {
    const store = memory();
    const { id } = store.createAlert(alert(), [copy('1')])!;
    assert.equal(store.addCopies(id, [copy('1'), copy('2', 'b', NOW + MINUTE)]), 1);
    assert.equal(store.addCopies(id, [copy('2', 'b', NOW + MINUTE)]), 0);
    assert.equal(store.alert(id)!.lastCopyAt, NOW + MINUTE);
  });
  test('finds a recent open or claimed alert for the same message', () => {
    const store = memory();
    const { id } = store.createAlert(alert(), [copy('1')])!;
    assert.equal(store.recentAlert('sam', 'hash', NOW)!.id, id);
    store.claim(id, 'x');
    assert.equal(store.recentAlert('sam', 'hash', NOW)!.id, id);
    assert.equal(store.recentAlert('sam', 'hash', NOW + 1), null);
    assert.equal(store.recentAlert('alex', 'hash', NOW), null);
    assert.equal(store.recentAlert('sam', 'other', NOW), null);
    store.markDeleted(id, 'x', NOW);
    assert.equal(store.recentAlert('sam', 'hash', NOW), null);
  });
  test('raises a level but never lowers it', () => {
    const store = memory();
    const { id } = store.createAlert(alert({ level: 'low', score: 30 }), [copy('1')])!;
    assert.equal(store.alert(id)!.highSince, null);
    assert.equal(store.raise(id, { level: 'medium', score: 50, reasons: [{ rule: 'repeat_many', points: 45 }] }, NOW + 1), true);
    assert.equal(store.raise(id, { level: 'low', score: 99, reasons: [] }, NOW + 2), false);
    assert.equal(store.raise(id, { level: 'high', score: 80, reasons: [] }, NOW + 3), true);
    const saved = store.alert(id)!;
    assert.deepEqual([saved.level, saved.score, saved.highSince, saved.content], ['high', 80, NOW + 3, 'free macbook']);
  });
  test('updates the reasons when the score grows within a level', () => {
    const store = memory();
    const { id } = store.createAlert(alert({ level: 'high', score: 80 }), [copy('1')])!;
    assert.equal(store.raise(id, { level: 'high', score: 100, reasons: [{ rule: 'repeat_many', points: 45 }] }, NOW + 5), true);
    assert.equal(store.raise(id, { level: 'high', score: 90, reasons: [] }, NOW + 6), false);
    const saved = store.alert(id)!;
    assert.deepEqual([saved.score, saved.highSince, saved.reasons.length], [100, NOW, 1]);
  });
  test('marks an edit once, and keeps the original text beside the new one', () => {
    const store = memory();
    const { id } = store.createAlert(alert(), [copy('1')])!;
    store.markEdited(id);
    assert.equal(store.alert(id)!.edited, true);
    assert.equal(store.alert(id)!.content, 'free macbook');
    store.markEdited(id, 'now worse');
    assert.match(store.alert(id)!.content!, /^free macbook\n[^]*now worse$/);
  });
  test('undoes a deletion that removed nothing, keeping the claim', () => {
    const store = memory();
    const { id } = store.createAlert(alert(), [copy('1')])!;
    store.claim(id, 'x');
    store.markDeleted(id, 'y', NOW);
    store.undoDelete(id);
    const saved = store.alert(id)!;
    assert.deepEqual([saved.status, saved.claimedBy, saved.deletedBy, saved.warning], ['claimed', 'x', null, null]);
  });
  test('treats warnings left unfinished by a stop as unconfirmed', () => {
    const store = memory();
    const [a, b] = ['1', '2'].map(id => store.createAlert(alert(), [copy(id)])!.id);
    store.markDeleted(a, 'x', NOW);
    store.markDeleted(b, 'x', NOW);
    store.setWarning(b, 'sent');
    store.closeUnfinishedWarnings();
    assert.deepEqual([store.alert(a)!.warning, store.alert(b)!.warning], ['unconfirmed', 'sent']);
  });
  test('counts earlier alerts for the same person', () => {
    const store = memory();
    store.createAlert(alert(), [copy('1')]);
    store.createAlert(alert({ authorId: 'alex' }), [copy('2')]);
    const { id } = store.createAlert(alert({ fingerprint: 'b' }), [copy('3')])!;
    assert.equal(store.earlierAlerts(id), 1);
  });
  test('remembers when a message is gone', () => {
    const store = memory();
    const { id } = store.createAlert(alert(), [copy('1'), copy('2')])!;
    assert.equal(store.markRemoved('1', NOW + 9), id);
    assert.equal(store.markRemoved('1', NOW + 10), null);
    assert.equal(store.markRemoved('unknown', NOW), null);
    assert.deepEqual(store.copies(id).map(c => c.removedAt), [NOW + 9, null]);
  });
  test('rejects a level, status or reason the database does not know', () => {
    assert.throws(() => memory().createAlert(alert({ level: 'huge' as 'high' }), [copy('1')]), /CHECK/);
  });
  test('saves nothing when part of an alert fails', () => {
    const store = memory();
    assert.throws(() => store.createAlert(alert(), [copy('1'), { messageId: '2', channelId: null as unknown as string, at: NOW }]));
    assert.equal(store.alertForMessage('1'), null);
    assert.equal(store.alert(1), null);
  });
});

describe('claims', () => {
  test('gives one winner', () => {
    const store = memory();
    const { id } = store.createAlert(alert(), [copy('1')])!;
    assert.deepEqual([store.claim(id, 'a'), store.claim(id, 'b')], [true, false]);
    assert.equal(store.alert(id)!.claimedBy, 'a');
  });
  test('can be handed back and claimed again', () => {
    const store = memory();
    const { id } = store.createAlert(alert(), [copy('1')])!;
    assert.equal(store.handBack(id, 'a'), false);
    store.claim(id, 'a');
    assert.equal(store.handBack(id, 'b'), false);
    assert.equal(store.handBack(id, 'a'), true);
    assert.deepEqual([store.alert(id)!.status, store.alert(id)!.claimedBy], ['open', null]);
    assert.equal(store.claim(id, 'b'), true);
  });
  test('can be taken over only from the person expected', () => {
    const store = memory();
    const { id } = store.createAlert(alert(), [copy('1')])!;
    store.claim(id, 'a');
    assert.equal(store.takeOver(id, 'x', 'admin'), false);
    assert.equal(store.takeOver(id, 'a', 'admin'), true);
    assert.equal(store.alert(id)!.claimedBy, 'admin');
  });
  test('marking deleted gives one winner and ends the claim', () => {
    const store = memory();
    const { id } = store.createAlert(alert(), [copy('1')])!;
    assert.deepEqual([store.markDeleted(id, 'a', NOW), store.markDeleted(id, 'b', NOW)], [true, false]);
    const saved = store.alert(id)!;
    assert.deepEqual([saved.status, saved.deletedBy, saved.deletedAt, saved.warning], ['deleted', 'a', NOW, 'pending']);
    assert.deepEqual([store.claim(id, 'c'), store.handBack(id, 'a'), store.takeOver(id, 'a', 'c')], [false, false, false]);
  });
});

describe('settings, channels and lists', () => {
  test('start with safe defaults', () => {
    const store = memory();
    assert.equal(store.get('trial'), true);
    assert.equal(store.get('staffChannelId'), null);
    assert.deepEqual(store.get('admins'), []);
    assert.deepEqual(store.rules(), { points: DEFAULT_POINTS, harmful: [], safePhrases: [], goodSites: [] });
  });
  test('watch and unwatch channels', () => {
    const store = memory();
    assert.equal(store.watch(['a', 'b', 'a']), 2);
    assert.equal(store.watch(['b', 'c']), 1);
    assert.equal(store.unwatch(['a', 'zzz']), 1);
    assert.deepEqual(store.watched(), ['b', 'c']);
  });
  test('add, change and remove words', () => {
    const store = memory();
    assert.equal(store.addTerm('harmful', 'bad', 'medium'), 'added');
    assert.equal(store.addTerm('harmful', 'bad', 'medium'), 'exists');
    assert.equal(store.addTerm('harmful', 'bad', 'high'), 'updated');
    assert.equal(store.addTerm('safe_phrase', 'bad'), 'added');
    assert.equal(store.addTerm('good_site', 'mychurch.org'), 'added');
    assert.deepEqual(store.rules().harmful, [{ value: 'bad', level: 'high' }]);
    assert.deepEqual([store.rules().safePhrases, store.rules().goodSites], [['bad'], ['mychurch.org']]);
    assert.equal(store.removeTerm('harmful', 'bad'), true);
    assert.equal(store.removeTerm('harmful', 'bad'), false);
    assert.deepEqual(store.rules().safePhrases, ['bad']);
  });
  test('changed points replace only their own rule', () => {
    const store = memory();
    store.set('points', { selling: 5 });
    assert.deepEqual(store.rules().points, { ...DEFAULT_POINTS, selling: 5 });
  });
});

describe('the database file', () => {
  test('keeps everything after closing and reopening', t => {
    const path = file(t);
    const first = new Store(path);
    first.set('admins', ['1', '2']);
    first.set('trial', false);
    first.watch(['rides']);
    const saved = first.createAlert(alert(), [copy('1')])!;
    first.close();
    for (let i = 0; i < 2; i++) {
      const again = new Store(path);
      assert.deepEqual([again.get('admins'), again.get('trial'), again.watched()], [['1', '2'], false, ['rides']]);
      assert.deepEqual(again.alert(saved.id), saved);
      again.close();
    }
  });
  test('refuses a file from a newer version of Herald', t => {
    const path = file(t);
    const raw = new Database(path);
    raw.pragma('user_version = 999');
    raw.close();
    assert.throws(() => new Store(path), /newer version of Herald/);
  });
  test('uses write-ahead logging, foreign keys and secure deletion', t => {
    const store = new Store(file(t));
    t.after(() => store.close());
    assert.deepEqual(['journal_mode', 'foreign_keys', 'secure_delete'].map(name => store.db.pragma(name, { simple: true })), ['wal', 1, 1]);
  });
  test('deleting an alert removes its message rows', () => {
    const store = memory();
    const { id } = store.createAlert(alert(), [copy('1'), copy('2')])!;
    store.db.prepare('DELETE FROM alerts WHERE id = ?').run(id);
    assert.deepEqual(store.copies(id), []);
    assert.equal(store.alertForMessage('1'), null);
  });
});

test('a flagged old message counts from when it was posted, not from when it was flagged', () => {
  const store = new Store(':memory:');
  const DAY = 86_400_000, NOW = Date.UTC(2026, 11, 28);
  store.createAlert({ authorId: 'sam', authorName: 'Sam', content: 'x', fingerprint: 'hash', level: 'low', score: 0, reasons: [], joinedAt: null, flaggedBy: 'ann', createdAt: NOW },
    [{ messageId: '1', channelId: 'rides', at: NOW - 3 * DAY }, { messageId: '2', channelId: 'rides', at: NOW - 2 * DAY }]);
  assert.equal(store.recentAlert('sam', 'hash', NOW - DAY), null);
  assert.equal(store.recentAlert('sam', 'hash', NOW - 2 * DAY)?.lastCopyAt, NOW - 2 * DAY);
});
