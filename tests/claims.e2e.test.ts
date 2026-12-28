import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { labels, until } from './fake-discord.js';
import { watchingProgram } from './program.js';

const SCAM = 'free nitro https://dlscord-gift.com/x';
const MINE = "I'll take care of it";
const BACK = 'Hand it back';
const claimButton = (post: any) => labels(post).find(label => label === MINE || label === BACK);

describe('the real program', { concurrency: 3 }, () => {
  test('claims, hands back and claims again, across a restart and a crash', async t => {
    const { fake, program, sam, helper, mediaRole, rides, waitForAlerts } = await watchingProgram(t);
    const media = fake.member('Mediaperson', { roles: [mediaRole] });
    fake.post(sam, rides, SCAM);
    const [alert] = await waitForAlerts(1);
    await fake.click(helper, alert, MINE);
    await until(() => labels(alert).includes(BACK), 'the claim to show');
    await program.restart();
    await fake.click(helper, alert, BACK);
    await until(() => labels(alert).includes(MINE), 'the alert to be open again');
    await fake.click(media, alert, MINE);
    await until(() => labels(alert).includes(BACK), 'the second claim to show');
    await program.kill();
    await program.start();
    const reply = await fake.clickId(helper, alert, 'alert:claim:1:');
    await until(() => reply.followUps.length, 'an answer');
    assert.match(reply.text, new RegExp(`<@${media.id}> is already taking care`));
  });

  test('a claim made just before a crash is not lost, even if it was never shown', async t => {
    const { fake, program, sam, helper, rides, waitForAlerts } = await watchingProgram(t, { expectErrors: true });
    fake.post(sam, rides, SCAM);
    const [alert] = await waitForAlerts(1);
    fake.fail('PATCH', /messages/, 500, 0, Infinity, { body: /is taking care/ });
    await fake.click(helper, alert, MINE);
    await until(() => /Posting/.test(program.output), 'the edit that shows the claim to fail');
    await program.kill();
    assert.equal(claimButton(alert), MINE);
    fake.recover();
    await program.start();
    await until(() => labels(alert).includes(BACK), 'the claim to show');
    assert.ok(alert.embeds[0].description.includes(`<@${helper.id}> is taking care`));
  });

  test('a visitor cannot use the buttons, but the admin list can', async t => {
    const { fake, admin, sam, rides, waitForAlerts } = await watchingProgram(t);
    const [visitor, elder] = [fake.member('Visitorr'), fake.member('Elderson')];
    fake.post(sam, rides, SCAM);
    const [alert] = await waitForAlerts(1);
    const reply = await fake.click(visitor, alert, MINE);
    await until(() => reply.followUps.length, 'an answer');
    assert.match(reply.text, /Only staff, media or the admin list/);
    await fake.pick(admin, await fake.command(admin, 'setup'), /admin list/i, [elder.id]);
    await fake.click(elder, alert, MINE);
    await until(() => labels(alert).includes(BACK), 'the claim to show');
  });
});
