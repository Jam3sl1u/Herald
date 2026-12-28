// Posts messages at the real program and watches only the staff channel.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { until } from './fake-discord.js';
import { watchingProgram } from './program.js';

const SCAM = 'free nitro https://dlscord-gift.com/x';
const BAIT = 'Earn $500/week from home, WhatsApp me';
const text = (alerts: any[]) => alerts.map(alert => alert.embeds[0].description).join('\n');

describe('the real program', { concurrency: 4 }, () => {
  test('alerts on scams among ordinary chat, and keeps all of it out of its log', async t => {
    const chat = ['hi everyone!', 'who needs a ride tonight?', 'Free pizza at the welcome night', 'https://www.youtube.com/watch?v=abc', '사랑해요', '🎉🎉🎉', 'I lost my iPhone at church'];
    const { fake, sam, rides, drivers, waitForAlerts } = await watchingProgram(t, { secrets: ['nitro', 'WhatsApp', 'pizza', 'dlscord'] });
    for (const line of chat) fake.post(sam, rides, line);
    fake.post(sam, rides, SCAM);
    for (const line of chat) fake.post(sam, drivers, `${line} again`);
    fake.post(sam, drivers, BAIT);
    const alerts = await waitForAlerts(2);
    assert.equal(alerts.length, 2);
    assert.ok(text(alerts).includes(SCAM) && text(alerts).includes(BAIT));
    assert.ok(!text(alerts).includes('pizza'));
  });

  test('ignores channels it was not asked to watch, and stops when one is removed', async t => {
    const { fake, admin, sam, rides, drivers, random, waitForAlerts } = await watchingProgram(t);
    fake.post(sam, random, `${SCAM}1`);
    await fake.pick(admin, await fake.command(admin, 'channels', { action: 'remove' }), /remove/i, [rides]);
    fake.post(sam, rides, `${SCAM}2`);
    fake.post(sam, drivers, `${SCAM}3`);
    const alerts = await waitForAlerts(1);
    assert.equal(alerts.length, 1);
    assert.ok(text(alerts).includes(`${SCAM}3`));
  });

  test('starts in trial mode: alerts post, but nobody is pinged', async t => {
    const { fake, sam, rides, waitForAlerts } = await watchingProgram(t);
    fake.post(sam, rides, SCAM);
    const [alert] = await waitForAlerts(1);
    assert.ok(!alert.content);
    assert.match(alert.embeds[0].footer.text, /Trial mode/);
  });

  test('posts every alert exactly once while Discord limits it', async t => {
    const { fake, sam, rides, staff, waitForAlerts } = await watchingProgram(t);
    const limit = fake.limit('POST', new RegExp(`/channels/${staff}/messages`), 5, 0.4);
    for (let i = 0; i < 12; i++) fake.post(sam, rides, `${SCAM}${i}`);
    const alerts = await waitForAlerts(12, 10_000);
    for (let i = 0; i < 12; i++) assert.equal(alerts.filter(a => a.embeds[0].description.includes(`${SCAM}${i}\n`)).length, 1, `number ${i}`);
    assert.ok(limit.used > 0);
  });

  test('posts an alert after an outage of the staff channel, without help', async t => {
    const { fake, program, sam, rides, staff, alerts, waitForAlerts } = await watchingProgram(t, { expectErrors: true, secrets: ['nitro'] });
    fake.fail('POST', new RegExp(`/channels/${staff}/messages`), 500, 0);
    fake.post(sam, rides, SCAM);
    await until(() => /posting/i.test(program.output), 'the failure to be logged');
    assert.equal(alerts().length, 0);
    fake.recover();
    assert.equal((await waitForAlerts(1)).length, 1);
  });

  test('posts an alert that was saved but not posted before a crash', async t => {
    const { fake, program, sam, rides, staff, alerts, waitForAlerts } = await watchingProgram(t, { expectErrors: true });
    fake.fail('POST', new RegExp(`/channels/${staff}/messages`), 503, 0);
    fake.post(sam, rides, SCAM);
    await until(() => /posting/i.test(program.output), 'the failure to be logged');
    await program.kill();
    fake.recover();
    await program.start();
    await waitForAlerts(1);
    await program.restart();
    assert.equal(alerts().length, 1);
  });

  test('keeps watching after the connection drops', async t => {
    const { fake, sam, rides, waitForAlerts } = await watchingProgram(t);
    fake.drop();
    await until(() => fake.identifies.length === 2, 'a new connection', 10_000);
    fake.post(sam, rides, SCAM);
    assert.equal((await waitForAlerts(1)).length, 1);
  });
});
