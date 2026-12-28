import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { until } from './fake-discord.js';
import { TOKEN, fakeTelegram } from './fake-telegram.js';
import { watchingProgram, type Program } from './program.js';

const SCAM = 'free nitro https://dlscord-gift.com/x';
const about = (post: any) => JSON.stringify(post.embeds);

/** Stops it as systemd would. systemd gives it 90 seconds, but nobody wants to wait that long. */
async function stopsInTime(program: Program) {
  const started = Date.now();
  await program.stop();
  assert.ok(Date.now() - started < 9000, `took ${Date.now() - started} ms`);
}

describe('the real program stops in time', { concurrency: 3 }, () => {
  test('during a long deletion, and tells staff after the restart', async t => {
    const { fake, program, helper, sam, rides, waitForAlerts } = await watchingProgram(t, { expectErrors: true });
    for (let i = 0; i < 6; i++) fake.post(sam, rides, SCAM);
    const [alert] = await waitForAlerts(1);
    await until(() => about(alert).includes('Posted 6 times'), 'every copy');
    const ask = await fake.click(helper, alert, 'Delete and warn');
    await until(() => ask.followUps.length, 'the question');
    const limit = fake.limit('DELETE', /messages/, 1, 60);
    await fake.click(helper, ask.followUps[0], 'Yes, delete and warn');
    await until(() => limit.used >= 1, 'the first deletion');
    await stopsInTime(program);
    limit.times = 0;
    await program.start();
    await until(() => /may not have arrived/.test(about(alert)), 'the result');
    assert.equal(sam.dms.length, 0);
  });

  test('while still signing in', async t => {
    const { fake, program } = await watchingProgram(t, { expectErrors: true });
    await program.stop();
    const limit = fake.limit('GET', /gateway/, 0, 60);
    const starting = program.start().catch(() => undefined);
    await until(() => limit.denied, 'Discord to make it wait', 15_000);
    await stopsInTime(program);
    await starting;
    await program.start();
  });

  test('while Telegram never answers, and sends the message after the restart', async t => {
    const telegram = await fakeTelegram(t);
    const { fake, program, admin, sam, rides, waitForAlerts } = await watchingProgram(t, {
      expectErrors: true, secrets: [TOKEN], settings: { TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: '-100123', TELEGRAM_API: telegram.config.api },
    });
    await fake.command(admin, 'trial', { mode: 'off' });
    telegram.next.push('never');
    fake.post(sam, rides, SCAM);
    await waitForAlerts(1);
    await until(() => telegram.received.length, 'the first try');
    await stopsInTime(program);
    await program.start();
    await until(() => telegram.delivered.length === 1, 'the message');
  });

  test('during a cleanup that Discord slows down, and finishes it later', async t => {
    const { fake, program, sam, rides, alerts, waitForAlerts } = await watchingProgram(t, { expectErrors: true });
    for (let i = 0; i < 8; i++) fake.post(sam, rides, `${SCAM} ${i}`);
    await waitForAlerts(8);
    const limit = fake.limit('PATCH', /messages/, 2, 60);
    await program.advance(31 * 86_400_000);
    await until(() => limit.used >= 2, 'the cleanup to start');
    await stopsInTime(program);
    limit.times = 0;
    await program.advance(86_400_001);
    await program.start();
    await until(() => alerts().length === 0, 'the cleanup to finish');
  });

  test('again and again, right after starting', async t => {
    const { fake, program, sam, rides, alerts, waitForAlerts } = await watchingProgram(t);
    for (let i = 0; i < 6; i++) await program.restart();
    fake.post(sam, rides, SCAM);
    await waitForAlerts(1);
    assert.equal(alerts().length, 1);
  });
});
