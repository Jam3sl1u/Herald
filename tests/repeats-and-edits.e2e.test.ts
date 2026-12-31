import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { until } from './fake-discord.js';
import { watchingProgram } from './program.js';

const SCAM = 'free nitro https://dlscord-gift.com/x';
const copies = (alert: any) => alert.embeds[0].fields?.[0]?.name ?? '';

describe('the real program', { concurrency: 3 }, () => {
  test('keeps one alert for a message spread over channels, minutes and a restart', async t => {
    const { fake, program, sam, rides, drivers, alerts, waitForAlerts } = await watchingProgram(t);
    fake.post(sam, rides, SCAM);
    await waitForAlerts(1);
    await program.advance(4 * 60_000);
    fake.post(sam, drivers, SCAM);
    await until(() => /2 times in 2 channels/.test(copies(alerts()[0])), 'the second copy');
    await program.restart();
    await program.advance(4 * 60_000);
    fake.post(sam, rides, SCAM);
    await until(() => /3 times in 2 channels/.test(copies(alerts()[0])), 'the third copy');
    await program.advance(11 * 60_000);
    fake.post(sam, rides, SCAM);
    assert.equal((await waitForAlerts(2)).length, 2);
  });

  test('catches a harmless message that is edited into a scam', async t => {
    const { fake, sam, rides, alerts, waitForAlerts } = await watchingProgram(t);
    const id = fake.post(sam, rides, 'anyone need a ride?');
    fake.edit(id, SCAM);
    await waitForAlerts(1);
    fake.edit(id, 'nothing to see here');
    await until(() => /Edited after/.test(alerts()[0].embeds[0].description), 'the edit to be shown');
    assert.ok(alerts()[0].embeds[0].description.includes(SCAM));
  });

  test('puts a deleted alert post back', async t => {
    const { fake, sam, rides, drivers, waitForAlerts } = await watchingProgram(t);
    fake.post(sam, rides, SCAM);
    const [first] = await waitForAlerts(1);
    fake.remove(first.id);
    fake.post(sam, drivers, SCAM);
    const [again] = await waitForAlerts(1);
    assert.notEqual(again.id, first.id);
  });
});
