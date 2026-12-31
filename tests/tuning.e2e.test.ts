// Changes what the real program looks for, through its own commands.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { watchingProgram } from './program.js';

const SCAM = 'free nitro https://dlscord-gift.com/x';
const MEDIUM = 'Earn $500/week from home, WhatsApp me';
const NEUTRAL = 'zorbified';

describe('the real program', { concurrency: 4 }, () => {
  test('uses a new harmful word at once, keeps it over a restart, and never logs it', async t => {
    const { fake, program, admin, sam, rides, alerts, waitForAlerts } = await watchingProgram(t, { secrets: [NEUTRAL] });
    fake.post(sam, rides, `so ${NEUTRAL} today`);
    await fake.command(admin, 'status');
    await fake.command(admin, 'words', { action: 'add', list: 'harmful', entry: NEUTRAL, level: 'high' });
    assert.equal(alerts().length, 0);
    fake.post(sam, rides, 'so Zorb\u200bified again');
    assert.match((await waitForAlerts(1))[0].embeds[0].title, /HIGH/);
    await program.advance(5 * 60_000);
    await program.restart();
    fake.post(sam, rides, `${NEUTRAL}!`);
    await waitForAlerts(2);
    await fake.command(admin, 'words', { action: 'remove', list: 'harmful', entry: NEUTRAL.toUpperCase() });
    fake.post(sam, rides, `${NEUTRAL}?? really`);
    fake.post(sam, rides, SCAM);
    assert.equal((await waitForAlerts(3)).length, 3);
    assert.ok(alerts()[2].embeds[0].description.includes(SCAM));
  });

  test('a safe phrase and a good site quiet the alerts they should', async t => {
    const { fake, admin, sam, rides, waitForAlerts } = await watchingProgram(t);
    await fake.command(admin, 'words', { action: 'add', list: 'safe_phrase', entry: 'Free tickets to the retreat' });
    await fake.command(admin, 'words', { action: 'add', list: 'good_site', entry: 'https://www.OurChurch.example/give?x=1' });
    fake.post(sam, rides, 'free tickets to the retreat, text me https://give.ourchurch.example/a');
    fake.post(sam, rides, SCAM);
    const alerts = await waitForAlerts(1);
    assert.equal(alerts.length, 1);
    assert.ok(alerts[0].embeds[0].description.includes(SCAM));
  });

  test('turning trial mode off starts pings from the next alert, and on stops them again', async t => {
    const { fake, program, admin, sam, rides, staffRole, mediaRole, waitForAlerts } = await watchingProgram(t);
    fake.post(sam, rides, `${SCAM}1`);
    await waitForAlerts(1);
    await fake.command(admin, 'trial', { mode: 'off' });
    fake.post(sam, rides, `${SCAM}2`);
    await waitForAlerts(2);
    await program.restart();
    fake.post(sam, rides, MEDIUM);
    await waitForAlerts(3);
    await fake.command(admin, 'trial', { mode: 'on' });
    fake.post(sam, rides, `${SCAM}4`);
    assert.deepEqual((await waitForAlerts(4)).map(alert => alert.content ?? ''), ['', `<@&${staffRole}> <@&${mediaRole}>`, `<@&${mediaRole}>`, '']);
  });

  test('new points change the level of the next message, and a reset brings the old one back', async t => {
    const { fake, admin, sam, rides, waitForAlerts } = await watchingProgram(t);
    await fake.command(admin, 'points', { rule: 'money_bait', points: 100 });
    fake.post(sam, rides, `${MEDIUM} one`);
    await waitForAlerts(1);
    await fake.command(admin, 'points', { rule: 'money_bait', reset: true });
    fake.post(sam, rides, `${MEDIUM} two`);
    assert.deepEqual((await waitForAlerts(2)).map(alert => alert.embeds[0].title.split(' ')[1]), ['HIGH', 'MEDIUM']);
  });

  test('a visitor cannot read or change any of it', async t => {
    const { fake, admin, sam } = await watchingProgram(t, { secrets: [NEUTRAL] });
    await fake.command(admin, 'words', { action: 'add', list: 'harmful', entry: NEUTRAL });
    for (const [name, options] of [['words', { action: 'list', list: 'harmful' }], ['words', { action: 'remove', list: 'harmful', entry: NEUTRAL }], ['points', { rule: 'selling', points: 0 }], ['trial', { mode: 'off' }]] as const) {
      const { text } = await fake.command(sam, name, options);
      assert.match(text, /Manage Server/);
      assert.ok(!text.includes(NEUTRAL));
    }
    assert.match((await fake.command(admin, 'words', { action: 'list', list: 'harmful' })).text, new RegExp(NEUTRAL));
    assert.match((await fake.command(admin, 'trial')).text, /is on/);
    assert.match((await fake.command(admin, 'points', { rule: 'selling' })).text, /20/);
  });
});
