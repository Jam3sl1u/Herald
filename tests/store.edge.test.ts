import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test, type TestContext } from 'node:test';
import Database from 'better-sqlite3';
import { describeError } from '../src/log.js';
import { isHigher, type Level } from '../src/score.js';
import { Store, type NewAlert } from '../src/store.js';
import { manyTimes } from './random.js';

const NOW = Date.UTC(2026, 11, 28);
const alert = (changes: Partial<NewAlert> = {}): NewAlert => ({
  authorId: 'sam', authorName: 'Sam', content: 'free macbook', fingerprint: 'hash', level: 'high', score: 90,
  reasons: [{ rule: 'selling', points: 20 }], joinedAt: null, createdAt: NOW, ...changes,
});
const copy = (messageId: string, channelId = 'rides', at = NOW) => ({ messageId, channelId, at });
const memory = () => new Store(':memory:');
function folder(t: TestContext) {
  const path = mkdtempSync(join(tmpdir(), 'herald-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

describe('compared with a simple model', () => {
  test('ownership follows the same path for any order of clicks', () => manyTimes(60, random => {
    const store = memory();
    const { id } = store.createAlert(alert(), [copy('1')])!;
    let owner: string | null = null, deletedBy: string | null = null;
    for (let i = 0; i < 40; i++) {
      const [me, other] = [random.pick(['ann', 'ben', 'cat']), random.pick(['ann', 'ben', 'cat'])];
      const was: string | null = owner;
      switch (random.int(0, 9)) {
        case 0: case 1: case 2: assert.equal(store.claim(id, me), !deletedBy && !was); if (!deletedBy && !was) owner = me; break;
        case 3: case 4: case 5: assert.equal(store.handBack(id, me), !deletedBy && was === me); if (!deletedBy && was === me) owner = null; break;
        case 6: case 7: case 8: assert.equal(store.takeOver(id, other, me), !deletedBy && was === other); if (!deletedBy && was === other) owner = me; break;
        case 9: if (random.chance(0.3)) { assert.equal(store.markDeleted(id, me, NOW), !deletedBy); deletedBy ??= me; } break;
      }
      const now = store.alert(id)!;
      assert.deepEqual([now.status, now.claimedBy, now.deletedBy], [deletedBy ? 'deleted' : owner ? 'claimed' : 'open', owner, deletedBy]);
    }
    store.close();
  }));

  test('levels only go up, and "high since" is set once', () => manyTimes(100, random => {
    const store = memory();
    const levels: Level[] = ['low', 'medium', 'high'];
    let level = random.pick(levels), score = random.int(0, 100), since = level === 'high' ? NOW : null;
    const { id } = store.createAlert(alert({ level, score }), [copy('1')])!;
    for (let i = 1; i <= 15; i++) {
      const to = { level: random.pick(levels), score: random.int(0, 200), reasons: [] };
      const up = store.raise(id, to, NOW + i);
      if (to.level !== level) assert.equal(up, isHigher(to.level, level));
      else assert.ok(!up || to.score > score, 'the same level may only gain points');
      if (up) { ({ level, score } = to); if (level === 'high') since ??= NOW + i; }
      const now = store.alert(id)!;
      assert.deepEqual([now.level, now.score, now.highSince], [level, score, since]);
    }
    store.close();
  }));

  test('a message belongs to one alert at most, however copies arrive', () => manyTimes(40, random => {
    const store = memory();
    const homes = new Map<string, number>();
    const ids: number[] = [];
    for (let i = 0; i < 40; i++) {
      const batch = [...new Set(Array.from({ length: random.int(1, 4) }, () => String(random.int(1, 30))))].map(id => copy(id, 'c', NOW + Number(id)));
      const fresh = batch.filter(c => !homes.has(c.messageId));
      let home: number;
      if (!ids.length || random.chance(0.5)) {
        const saved = store.createAlert(alert(), batch);
        assert.equal(saved === null, fresh.length === 0);
        if (!saved) continue;
        ids.push(home = saved.id);
      } else {
        home = random.pick(ids);
        assert.equal(store.addCopies(home, batch), fresh.length);
      }
      for (const { messageId } of fresh) homes.set(messageId, home);
    }
    for (const [messageId, id] of homes) assert.equal(store.alertForMessage(messageId)!.id, id);
    for (const id of ids) assert.equal(store.alert(id)!.lastCopyAt, Math.max(...store.copies(id).map(c => c.at)));
    store.close();
  }));
});

describe('text of every kind is stored exactly', () => {
  const TEXTS = ["'); DROP TABLE alerts; --", '"quotes" \'and\' `ticks`', 'NUL \u0000 inside', '👨‍👩‍👧 🇺🇸 中文 العربية', '\n\n\t ', '', '%s %d ? :name @x', 'x'.repeat(100_000), '{"json": [1,2]}', '\\', '</script>'];
  for (const text of TEXTS) test(JSON.stringify(text.slice(0, 30)), () => {
    const store = memory();
    const saved = store.createAlert(alert({ content: text, authorName: text, authorId: text, fingerprint: text }), [copy(`${text}1`)])!;
    assert.deepEqual([saved.content, saved.authorName, saved.authorId], [text, text, text]);
    assert.equal(store.recentAlert(text, text, 0)!.id, saved.id);
    assert.equal(store.alertForMessage(`${text}1`)!.id, saved.id);
    if (text) assert.equal(store.addTerm('harmful', text, 'low'), 'added');
    store.set('staffRoles', [text]);
    assert.deepEqual(store.get('staffRoles'), [text]);
    assert.ok(store.alert(saved.id), 'the table must still be there');
  });
  test('a broken character is replaced, not refused', () => assert.equal(memory().createAlert(alert({ content: 'a\ud800b' }), [copy('1')])!.content, 'a\ufffdb'));
});

describe('asking for things that are not there', () => {
  test('changes nothing and does not fail', () => {
    const store = memory();
    for (const id of [0, -1, 999, NaN, 1.5, Number.MAX_SAFE_INTEGER]) {
      assert.equal(store.alert(id), null);
      assert.deepEqual([store.claim(id, 'x'), store.handBack(id, 'x'), store.takeOver(id, 'x', 'y'), store.markDeleted(id, 'x', NOW)], [false, false, false, false]);
      assert.equal(store.raise(id, { level: 'high', score: 1, reasons: [] }, NOW), false);
      assert.deepEqual(store.copies(id), []);
      assert.equal(store.earlierAlerts(id), 0);
    }
    assert.equal(store.markRemoved('nope', NOW), null);
    assert.equal(store.unwatch(['nope']), 0);
    assert.equal(store.watch([]), 0);
    assert.equal(store.removeTerm('harmful', 'nope'), false);
  });
  test('adding copies to an alert that does not exist fails and saves nothing', () => {
    const store = memory();
    assert.throws(() => store.addCopies(999, [copy('1')]));
    assert.equal(store.alertForMessage('1'), null);
  });
});

describe('the file', () => {
  /** Saves alerts one after another, and prints each number once it is saved. */
  const WRITER = `
    import { Store } from ${JSON.stringify(new URL('../src/store.ts', import.meta.url).href)};
    const store = new Store(process.argv[1]);
    for (let i = 1; ; i++) {
      store.createAlert({ authorId: 'sam', authorName: 'Sam', content: 'x'.repeat(3000), fingerprint: 'h', level: 'high', score: 1, reasons: [], joinedAt: null, createdAt: i }, [1, 2, 3].map(n => ({ messageId: i + '-' + n, channelId: 'c', at: i })));
      store.markDeleted(i, 'ann', i);
      process.stdout.write(i + '\\n');
      await new Promise(resolve => setImmediate(resolve));
    }`;
  for (const wait of [30, 80, 150]) {
    test(`survives being killed after about ${wait} ms of writing`, async t => {
      const path = join(folder(t), 'herald.db');
      const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', WRITER, path], { stdio: ['ignore', 'pipe', 'inherit'] });
      let output = '';
      child.stdout.on('data', data => { output += data; });
      await new Promise(resolve => child.stdout.once('data', resolve));
      await new Promise(resolve => setTimeout(resolve, wait));
      child.kill('SIGKILL');
      await new Promise(resolve => child.once('close', resolve));
      const confirmed = Number(output.trimEnd().split('\n').at(-1));
      const store = new Store(path);
      assert.equal(store.db.pragma('integrity_check', { simple: true }), 'ok');
      const count = store.db.prepare('SELECT count(*) FROM alerts').pluck().get() as number;
      assert.ok(count >= confirmed && confirmed > 0, `confirmed ${confirmed}, found ${count}`);
      for (let id = 1; id <= count; id++) assert.equal(store.copies(id).length, 3, 'an alert was saved without its copies');
      assert.ok(store.createAlert(alert(), [copy('after')]), 'must still be writable');
      store.close();
    });
  }

  test('two programs sharing it for a moment, as during a restart, both save', t => {
    const path = join(folder(t), 'herald.db');
    const [old, fresh] = [new Store(path), new Store(path)];
    for (let i = 0; i < 50; i++) {
      assert.ok(old.createAlert(alert(), [copy(`old${i}`)]));
      assert.ok(fresh.createAlert(alert(), [copy(`new${i}`)]));
    }
    assert.equal(fresh.claim(1, 'ann'), true);
    assert.equal(old.claim(1, 'ben'), false, 'only one may win');
    old.close();
    assert.equal(fresh.db.prepare('SELECT count(*) FROM alerts').pluck().get(), 100);
    fresh.close();
  });

  test('a file that is not a database is refused and left alone', t => {
    const path = join(folder(t), 'herald.db');
    writeFileSync(path, 'my secret diary '.repeat(100));
    assert.throws(() => new Store(path), error => describeError(error) === 'code SQLITE_NOTADB');
    assert.equal(readFileSync(path, 'utf8'), 'my secret diary '.repeat(100));
  });

  test('a folder that does not exist gives an error without the path', t => {
    assert.throws(() => new Store(join(folder(t), 'private-name', 'herald.db')), error => !describeError(error).includes('private-name'));
  });

  test('a file it may only read gives an error instead of losing alerts quietly', { skip: process.getuid?.() === 0 && 'root can write anything' }, t => {
    const path = join(folder(t), 'herald.db');
    new Store(path).close();
    chmodSync(path, 0o400);
    assert.throws(() => new Store(path).createAlert(alert(), [copy('1')]));
  });

  test('opening it many times never repeats the setup', t => {
    const path = join(folder(t), 'herald.db');
    for (let i = 1; i <= 10; i++) {
      const store = new Store(path);
      store.createAlert(alert(), [copy(String(i))]);
      store.close();
    }
    const db = new Database(path);
    assert.equal(db.prepare('SELECT count(*) FROM alerts').pluck().get(), 10);
    db.close();
  });

  test('stays quick with 20,000 alerts', () => {
    const store = memory();
    store.db.transaction(() => { for (let i = 0; i < 20_000; i++) store.createAlert(alert({ authorId: `p${i % 200}`, fingerprint: `f${i % 1000}` }), [copy(String(i), 'c', NOW + i)]); })();
    const started = performance.now();
    for (let i = 0; i < 200; i++) {
      store.recentAlert(`p${i}`, `f${i}`, 0);
      store.alertForMessage(String(i * 50));
      store.earlierAlerts(19_000 + i);
    }
    assert.ok(performance.now() - started < 500, `${Math.round(performance.now() - started)} ms for 600 lookups`);
  });
});

describe('settings', () => {
  test('one broken value does not spread to the others', () => {
    const store = memory();
    store.set('staffRoles', ['1']);
    store.db.prepare(`INSERT INTO settings VALUES ('mediaRoles', 'not json')`).run();
    assert.deepEqual(store.get('staffRoles'), ['1']);
    assert.throws(() => store.get('mediaRoles'));
    store.set('mediaRoles', []);
    assert.deepEqual(store.get('mediaRoles'), []);
  });
  test('points for a rule that no longer exists are harmless', () => {
    const store = memory();
    store.set('points', { gone: 5 } as never);
    assert.equal(store.rules().points.selling, 20);
  });
  test('the caller cannot change the defaults by accident', () => {
    const store = memory();
    store.get('admins').push('intruder');
    assert.deepEqual(memory().get('admins'), []);
  });
});
