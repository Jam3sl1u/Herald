import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DateTime } from 'luxon';
import { until } from './fake-discord.js';
import { watchingProgram } from './program.js';

const HOUR = 3_600_000;

test('the real program posts one summary after 6 pm Pacific, even over a crash', async t => {
  const { fake, program, sam, rides, staff } = await watchingProgram(t, { secrets: ['bit.ly'] });
  const summaries = () => fake.messagesIn(staff).map(message => message.content as string).filter(content => /Daily summary/.test(content));
  const local = () => DateTime.fromMillis(fake.now(), { zone: 'America/Los_Angeles' });
  // Get past today's 6 pm first, whatever time this test runs at.
  await program.advance(local().plus({ days: 1 }).set({ hour: 12, minute: 0 }).toMillis() - fake.now());
  const before = summaries().length;
  const id = fake.post(sam, rides, 'https://bit.ly/3xyz');
  await until(() => program.minutes(5), 'some minutes to pass');
  assert.equal(summaries().length, before, 'nothing at noon');
  await program.kill();
  await program.advance(7 * HOUR);
  await program.start();
  await until(() => summaries().some(content => content.includes(id)), 'the summary');
  await program.kill();
  await program.start();
  await until(() => program.minutes(5), 'some minutes to pass');
  assert.equal(summaries().filter(content => content.includes(id)).length, 1);
});
