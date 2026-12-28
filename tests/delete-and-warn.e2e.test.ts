import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { labels, until } from './fake-discord.js';
import { watchingProgram } from './program.js';

const SCAM = 'free nitro https://dlscord-gift.com/x';
const DELETE = 'Delete and warn';
const YES = 'Yes, delete and warn';
const about = (post: any) => JSON.stringify(post.embeds);

async function asked(t: Parameters<typeof watchingProgram>[0], copies: number, options = {}) {
  const world = await watchingProgram(t, { secrets: ['nitro', 'dlscord'], ...options });
  const { fake, helper, sam, rides, waitForAlerts } = world;
  for (let i = 0; i < copies; i++) fake.post(sam, rides, SCAM);
  const [alert] = await waitForAlerts(1);
  if (copies > 1) await until(() => about(alert).includes(`Posted ${copies} times`), 'every copy');
  const ask = await fake.click(helper, alert, DELETE);
  await until(() => ask.followUps.length, 'the question');
  return { ...world, alert, question: ask.followUps[0] };
}

describe('the real program', { concurrency: 3 }, () => {
  test('deletes, warns and says so, without logging anything private', async t => {
    const { fake, helper, sam, rides, alert, question } = await asked(t, 3);
    assert.equal(fake.messagesIn(rides).length, 3);
    await fake.click(helper, question, YES);
    await until(() => /was delivered/.test(about(alert)), 'the result');
    assert.equal(fake.messagesIn(rides).length, 0);
    assert.equal(sam.dms.length, 1);
    assert.doesNotMatch(sam.dms[0].content, /nitro|https?:/);
    assert.deepEqual(labels(alert), []);
  });

  test('killed halfway: never warns twice, and lists what is left', async t => {
    const { fake, program, helper, sam, rides, alert, question } = await asked(t, 8);
    const limit = fake.limit('DELETE', /messages/, 3, 60);
    await fake.click(helper, question, YES);
    await until(() => fake.messagesIn(rides).length === 5, 'three deletions');
    await program.kill();
    limit.times = 0;
    await program.start();
    await until(() => /may not have arrived/.test(about(alert)), 'the result');
    assert.match(about(alert), /Couldn't delete 5 copies|Couldn't delete 6 copies/);
    await program.restart();
    assert.equal(sam.dms.length, 0);
    assert.equal(fake.messagesIn(rides).length, 5);
  });

  test('stopped as systemd does it, a short deletion is finished first', async t => {
    const { fake, program, helper, sam, rides, question } = await asked(t, 4);
    fake.limit('DELETE', /messages/, 2, 0.5);
    await fake.click(helper, question, YES);
    await program.stop();
    assert.equal(fake.messagesIn(rides).length, 0);
    assert.equal(sam.dms.length, 1);
    await program.start();
    await fake.command(helper, 'status');
    assert.equal(sam.dms.length, 1);
  });
});
