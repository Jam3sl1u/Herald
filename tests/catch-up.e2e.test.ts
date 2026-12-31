import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { until } from './fake-discord.js';
import { watchingProgram } from './program.js';

const SCAM = 'free nitro https://dlscord-gift.com/x';
const HOUR = 3_600_000;

describe('the real program', { concurrency: 3 }, () => {
  test('finds what was posted while it was crashed', async t => {
    const { fake, program, sam, rides, drivers, random, alerts, waitForAlerts } = await watchingProgram(t);
    await until(() => program.minutes(2), 'the time to be saved');
    await program.kill();
    fake.post(sam, rides, 'hello', { silent: true });
    fake.post(sam, rides, SCAM, { silent: true });
    fake.post(sam, drivers, SCAM, { silent: true });
    fake.post(sam, random, `${SCAM} elsewhere`, { silent: true });
    await program.advance(HOUR);
    await program.start();
    const [alert] = await waitForAlerts(1);
    await until(() => /2 times in 2 channels/.test(JSON.stringify(alert.embeds)), 'both copies');
    await program.restart();
    fake.post(sam, rides, `${SCAM} new`);
    await waitForAlerts(2);
    assert.equal(alerts().length, 2);
  });

  test('finds what was posted while the connection was down', async t => {
    const { fake, program, sam, rides, waitForAlerts } = await watchingProgram(t);
    await until(() => program.minutes(2), 'the time to be saved');
    fake.post(sam, rides, SCAM, { silent: true });
    fake.drop();
    assert.equal((await waitForAlerts(1, 10_000)).length, 1);
  });

  test('does not dig up old messages the first time it runs', async t => {
    const { fake, sam, rides, waitForAlerts } = await watchingProgram(t);
    fake.post(sam, rides, `${SCAM} old`, { silent: true });
    fake.post(sam, rides, SCAM);
    assert.equal((await waitForAlerts(1)).length, 1);
  });
});
