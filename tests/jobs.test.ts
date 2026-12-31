import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Jobs } from '../src/jobs.js';

test('runs every job even when one fails', async t => {
  const errors = t.mock.method(console, 'error', () => undefined);
  const ran: string[] = [];
  await new Jobs({ first: () => { ran.push('first'); throw new Error('no'); }, second: async () => { ran.push('second'); } }).run();
  assert.deepEqual(ran, ['first', 'second']);
  assert.equal(errors.mock.callCount(), 1);
});

test('never runs two rounds at once', async () => {
  let running = 0, most = 0, rounds = 0;
  const jobs = new Jobs({ slow: async () => { most = Math.max(most, ++running); rounds++; await new Promise(r => setTimeout(r, 5)); running--; } });
  await Promise.all([jobs.run(), jobs.run(), jobs.run()]);
  assert.equal(most, 1);
  assert.equal(rounds, 1);
});

test('runs every minute until stopped', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let rounds = 0;
  const jobs = new Jobs({ count: () => { rounds++; } });
  jobs.start();
  for (let i = 0; i < 3; i++) { t.mock.timers.tick(60_000); await jobs.idle(); }
  assert.equal(rounds, 3);
  jobs.stop();
  t.mock.timers.tick(60_000);
  await jobs.idle();
  assert.equal(rounds, 3);
});
