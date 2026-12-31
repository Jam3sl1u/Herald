import assert from 'node:assert/strict';
import { describe, test, type TestContext } from 'node:test';
import { labels, until } from './fake-discord.js';
import { TOKEN, fakeTelegram } from './fake-telegram.js';
import { watchingProgram } from './program.js';

const SCAM = 'free nitro https://dlscord-gift.com/x';
const MINUTE = 60_000;

async function setup(t: TestContext) {
  const telegram = await fakeTelegram(t);
  const world = await watchingProgram(t, { secrets: [TOKEN, 'nitro'], settings: { TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: '-100123', TELEGRAM_API: telegram.config.api } });
  const { fake, admin, staff } = world;
  const elder = fake.member('Elderson');
  await fake.pick(admin, await fake.command(admin, 'setup'), /admin list/i, [elder.id]);
  await fake.command(admin, 'trial', { mode: 'off' });
  const pings = () => fake.messagesIn(staff).filter(message => /nobody has taken/i.test(message.content));
  /** Gives Herald a few of its minutes to do something it should not. */
  const wait = () => new Promise(resolve => setTimeout(resolve, 300));
  return { ...world, elder, telegram, pings, wait };
}

describe('the real program', { concurrency: 2 }, () => {
  test('pings the admin list and Telegram once after 10 minutes, even if it was down at the time', async t => {
    const { fake, program, elder, sam, rides, telegram, pings, wait, waitForAlerts } = await setup(t);
    fake.post(sam, rides, SCAM);
    await waitForAlerts(1);
    await until(() => telegram.delivered.length === 1, 'the first Telegram message');
    await program.advance(8 * MINUTE);
    await wait();
    assert.equal(pings().length, 0);
    await program.kill();
    await program.advance(5 * MINUTE);
    await program.start();
    await until(() => pings().length, 'the ping');
    assert.ok(pings()[0].content.includes(`<@${elder.id}>`));
    await until(() => telegram.delivered.length === 2, 'the second Telegram message');
    await program.restart();
    await program.advance(60 * MINUTE);
    await wait();
    assert.deepEqual([pings().length, telegram.delivered.length], [1, 2]);
  });

  test('stays quiet when someone took it, and speaks up when they hand it back late', async t => {
    const { fake, program, helper, sam, rides, pings, wait, waitForAlerts } = await setup(t);
    fake.post(sam, rides, SCAM);
    const [alert] = await waitForAlerts(1);
    await fake.click(helper, alert, "I'll take care of it");
    await until(() => labels(alert).includes('Hand it back'), 'the claim to show');
    await program.advance(30 * MINUTE);
    await wait();
    assert.equal(pings().length, 0);
    await fake.click(helper, alert, 'Hand it back');
    await until(() => pings().length === 1, 'the ping');
  });
});
