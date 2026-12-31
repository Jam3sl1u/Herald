import assert from 'node:assert/strict';
import { describe, test, type TestContext } from 'node:test';
import { until } from './fake-discord.js';
import { TOKEN, fakeTelegram } from './fake-telegram.js';
import { watchingProgram } from './program.js';

const SCAM = 'free nitro https://dlscord-gift.com/x';

async function setup(t: TestContext, options = {}) {
  const telegram = await fakeTelegram(t);
  const world = await watchingProgram(t, { secrets: [TOKEN, 'very-secret', 'nitro'], settings: { TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: '-100123', TELEGRAM_API: telegram.config.api }, ...options });
  telegram.limit.now = () => world.fake.now();
  return { ...world, telegram };
}

describe('the real program', { concurrency: 3 }, () => {
  test('tells Telegram about high alerts only after trial mode ends', async t => {
    const { fake, admin, sam, rides, telegram, waitForAlerts } = await setup(t);
    fake.post(sam, rides, `${SCAM} one`);
    await waitForAlerts(1);
    await fake.command(admin, 'trial', { mode: 'off' });
    fake.post(sam, rides, 'Earn $500/week from home, WhatsApp me');
    fake.post(sam, rides, `${SCAM} two`);
    const alerts = await waitForAlerts(3);
    await until(() => telegram.delivered.length, 'the Telegram message');
    assert.equal(telegram.received.length, 1);
    const second = alerts.find(alert => alert.embeds[0].description.includes(`${SCAM} two`));
    assert.ok(telegram.delivered[0].includes(second.id));
    assert.doesNotMatch(telegram.delivered[0], /nitro|Samwise|dlscord/);
  });

  test('keeps trying through an outage and a crash, and sends it once', async t => {
    const { fake, program, admin, sam, rides, telegram, waitForAlerts } = await setup(t, { expectErrors: true });
    await fake.command(admin, 'trial', { mode: 'off' });
    telegram.next.push('hang up', { status: 429, retryAfter: 100 });
    fake.post(sam, rides, SCAM);
    await waitForAlerts(1);
    await until(() => telegram.received.length === 1, 'the first try');
    await until(() => /to Telegram/.test(program.output), 'the failure to be logged');
    await program.kill();
    await program.start();
    await program.advance(60_000);
    await until(() => telegram.received.length === 2, 'the second try');
    await until(() => program.output.match(/to Telegram/g)!.length === 2, 'the wait to be logged');
    await program.advance(120_000);
    await until(() => telegram.delivered.length, 'the message');
    await program.restart();
    // Stays under 10 minutes in all, when Telegram would hear that nobody took it.
    await program.advance(300_000);
    await until(() => program.minutes(4), 'a few more rounds');
    assert.equal(telegram.delivered.length, 1);
  });

  test('stops cleanly while Telegram never answers', async t => {
    const { fake, program, admin, sam, rides, telegram, waitForAlerts } = await setup(t, { expectErrors: true });
    await fake.command(admin, 'trial', { mode: 'off' });
    telegram.next.push('never');
    fake.post(sam, rides, SCAM);
    await waitForAlerts(1);
    await until(() => telegram.received.length === 1, 'the first try');
    const started = Date.now();
    await program.stop();
    assert.ok(Date.now() - started < 9000);
    await program.start();
    await until(() => telegram.delivered.length === 1, 'the message');
  });

  test('works without Telegram when it is not set up', async t => {
    const { fake, admin, sam, rides, waitForAlerts } = await watchingProgram(t);
    await fake.command(admin, 'trial', { mode: 'off' });
    fake.post(sam, rides, SCAM);
    await waitForAlerts(1);
    assert.match((await fake.command(admin, 'status')).text, /Telegram: not set up/);
  });
});
