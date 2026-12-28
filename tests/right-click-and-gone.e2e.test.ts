import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { labels, until } from './fake-discord.js';
import { watchingProgram } from './program.js';

const ACTION = 'Delete and warn';
const YES = 'Yes, delete and warn';
const RUDE = 'you are all fools';
const about = (post: any) => JSON.stringify(post.embeds);

describe('the real program', { concurrency: 3 }, () => {
  test('staff can delete and warn for a message it never flagged, and it is not logged', async t => {
    const { fake, program, helper, sam, random, waitForAlerts } = await watchingProgram(t, { secrets: ['fools'] });
    const id = fake.post(sam, random, RUDE);
    const ask = await fake.menuAction(helper, id, ACTION);
    await until(() => ask.message?.components?.length, 'the question');
    await program.restart();
    await fake.click(helper, ask, YES);
    const [alert] = await waitForAlerts(1);
    await until(() => /was delivered/.test(about(alert)), 'the result');
    assert.equal(fake.messagesIn(random).length, 0);
    assert.equal(sam.dms.length, 1);
    assert.ok(!alert.content);
  });

  test('members cannot use it, even on their own message', async t => {
    const { fake, sam, random } = await watchingProgram(t);
    const id = fake.post(sam, random, RUDE);
    const ask = await fake.menuAction(sam, id, ACTION);
    await until(() => /Only staff, media or the admin list/.test(ask.text), 'the refusal');
    assert.equal(fake.messagesIn(random).length, 1);
  });

  test('a scam its author deleted can still be answered with a warning, sent once', async t => {
    const { fake, program, helper, sam, rides, waitForAlerts } = await watchingProgram(t);
    const id = fake.post(sam, rides, 'free nitro https://dlscord-gift.com/x');
    const [alert] = await waitForAlerts(1);
    fake.remove(id);
    await until(() => labels(alert).includes('Send warning'), 'the message to be marked as gone');
    await program.restart();
    const ask = await fake.click(helper, alert, 'Send warning');
    await until(() => ask.followUps.length, 'the question');
    await fake.click(helper, ask.followUps[0], 'Yes, send it');
    await until(() => /was delivered/.test(about(alert)), 'the result');
    await program.restart();
    assert.equal(sam.dms.length, 1);
  });
});
