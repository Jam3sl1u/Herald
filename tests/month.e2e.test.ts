import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { DateTime } from 'luxon';
import { labels, until } from './fake-discord.js';
import { TOKEN, fakeTelegram } from './fake-telegram.js';
import { watchingProgram } from './program.js';

const HOUR = 3_600_000;
const SCAM = 'free nitro https://dlscord-gift.com/x';

test('35 days in the life of the real program', { timeout: 55_000 }, async t => {
  const telegram = await fakeTelegram(t);
  const { fake, program, admin, helper, sam, rides, drivers, staff, alerts } = await watchingProgram(t, {
    secrets: [TOKEN, 'nitro', 'zebra'], settings: { TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: '-100123', TELEGRAM_API: telegram.config.api },
  });
  const elder = fake.member('Elderson');
  await fake.pick(admin, await fake.command(admin, 'setup'), /admin list/i, [elder.id]);
  await fake.command(admin, 'trial', { mode: 'off' });
  const plain = (pattern: RegExp) => fake.messagesIn(staff).filter(message => pattern.test(message.content));
  const alertAbout = (day: number, what: string) => alerts().find(alert => alert.embeds[0].description?.includes(`${what} day${day}.`));
  // Start at noon Pacific, so every day looks the same.
  await program.advance(DateTime.fromMillis(fake.now(), { zone: 'America/Los_Angeles' }).plus({ days: 1 }).set({ hour: 12, minute: 0 }).toMillis() - fake.now());

  let pings = 0, sent = 0, deleted = 0;
  for (let day = 1; day <= 35; day++) {
    // Chatter, something low, a claimed high alert, and one nobody takes.
    fake.post(sam, rides, `ride to church on day ${day}?`);
    const low = fake.post(sam, drivers, `https://bit.ly/day${day}`);
    const scam = fake.post(sam, rides, `${SCAM} zebra-first day${day}.`);
    await until(() => alertAbout(day, 'zebra-first'), `the alert of day ${day}`);
    const alert = alertAbout(day, 'zebra-first')!;
    if (day % 2) {
      const ask = await fake.click(helper, alert, 'Delete and warn');
      await until(() => ask.followUps.length, `the question of day ${day}`);
      await fake.click(helper, ask.followUps[0], 'Yes, delete and warn');
      await until(() => /was delivered/.test(JSON.stringify(alert.embeds)), `the warning of day ${day}`);
      assert.ok(!fake.messagesIn(rides).some(message => message.id === scam));
      deleted++;
    } else {
      await fake.click(helper, alert, "I'll take care of it");
      await until(() => labels(alert).includes('Hand it back'), `the claim of day ${day}`);
    }
    sent++;
    if (day % 5 === 0) {
      fake.post(sam, drivers, `${SCAM} zebra-second day${day}.`);
      await until(() => alertAbout(day, 'zebra-second'), `the second alert of day ${day}`);
      await until(() => telegram.delivered.length === sent + 1, `Telegram on day ${day}`);
      await program.advance(HOUR / 4);
      pings++;
      sent += 2;
      await until(() => plain(/nobody has taken/i).length === pings, `the backup ping of day ${day}`);
    }
    await until(() => telegram.delivered.length === sent, `Telegram on day ${day}`);
    // Some nights it restarts or crashes, once it has noted that Telegram got the message.
    const noon = fake.now() / 1000 - 3600;
    while (Number(/Last message sent <t:(\d+)/.exec((await fake.command(admin, 'status')).text)?.[1] ?? 0) < noon) await new Promise(resolve => setTimeout(resolve, 20));
    if (day % 7 === 0) await program.restart();
    if (day % 11 === 0) { await program.kill(); await program.start(); }
    await program.advance(8 * HOUR);
    await until(() => plain(/Daily summary/).some(message => message.content.includes(low)), `the summary of day ${day}`);
    await program.advance(DateTime.fromMillis(fake.now(), { zone: 'America/Los_Angeles' }).plus({ days: 1 }).set({ hour: 12, minute: 0 }).toMillis() - fake.now());
  }

  await until(() => plain(/Alert expired/).length >= 5, 'old alerts to expire');
  assert.equal(plain(/Daily summary/).length, 35);
  assert.equal(plain(/nobody has taken/i).length, 7);
  assert.equal(telegram.delivered.length, sent);
  assert.equal(sam.dms.length, deleted);
  assert.equal(fake.messagesIn(rides).length, 35 * 2 - deleted);
  for (let day = 1; day <= 5; day++) assert.equal(alertAbout(day, 'zebra-first'), undefined, `day ${day} should be gone`);
  assert.ok(alertAbout(20, 'zebra-first'), 'recent alerts stay');
  await program.stop();
  const files = readdirSync(program.folder).map(name => readFileSync(join(program.folder, name)).toString('latin1')).join('\n');
  assert.ok(files.includes('zebra-first day20.'), 'the check must be able to find text');
  for (let day = 1; day <= 4; day++) assert.ok(!files.includes(`zebra-first day${day}.`), `day ${day} is still on disk`);
});
