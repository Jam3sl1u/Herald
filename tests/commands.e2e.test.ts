// Sets Herald up the way a person would, with the real program, and restarts it.
import assert from 'node:assert/strict';
import { describe, test, type TestContext } from 'node:test';
import { GUILD_ID } from './fake-discord.js';
import { startProgram } from './program.js';

const start = (t: TestContext, options = {}) => startProgram(t, fake => ({
  admin: fake.member('Adminna', { manageServer: true }), pastor: fake.member('Pastorr'), visitor: fake.member('Visitorr'),
  staffRole: fake.role('Staff'), mediaRole: fake.role('Media'),
  rides: fake.channel('rides'), drivers: fake.channel('drivers'), staff: fake.channel('staff', { hideFrom: [GUILD_ID] }),
}), options);

describe('the real program', { concurrency: 4 }, () => {
  test('is set up from nothing, and remembers it after a restart and a crash', async t => {
    const { fake, program, admin, pastor, staffRole, mediaRole, rides, drivers, staff } = await start(t);
    assert.match((await fake.command(admin, 'status')).text, /staff channel: none/i);
    const menu = await fake.command(admin, 'setup');
    await fake.pick(admin, menu, /staff channel/i, [staff]);
    await fake.pick(admin, menu, /staff roles/i, [staffRole]);
    await fake.pick(admin, menu, /media roles/i, [mediaRole]);
    await fake.pick(admin, menu, /admin list/i, [pastor.id]);
    await fake.pick(admin, await fake.command(admin, 'channels', { action: 'add' }), /add/i, [rides, drivers]);
    const check = async () => {
      const { text } = await fake.command(admin, 'status');
      for (const mention of [`<#${staff}>`, `<@&${staffRole}>`, `<@&${mediaRole}>`, `<@${pastor.id}>`, `<#${rides}>`, `<#${drivers}>`]) assert.ok(text.includes(mention), `${mention} is missing from:\n${text}`);
    };
    await check();
    await program.restart();
    await check();
    await program.kill();
    await program.start();
    await check();
    assert.equal(fake.commands.filter(c => c.name === 'herald').length, 1);
  });

  test('ignores a visitor who tries every command, and changes nothing', async t => {
    const { fake, admin, visitor, rides, staff } = await start(t);
    for (const [name, options] of [['setup', {}], ['channels', { action: 'add' }], ['status', {}]] as const) assert.match((await fake.command(visitor, name, options)).text, /Manage Server/);
    await fake.pick(visitor, await fake.command(admin, 'setup'), /staff channel/i, [staff]);
    await fake.pick(visitor, await fake.command(admin, 'channels', { action: 'add' }), /add/i, [rides]);
    const { text } = await fake.command(admin, 'status');
    assert.ok(!text.includes(staff) && !text.includes(rides), text);
  });

  test('still answers when Discord limits its replies', async t => {
    const { fake, admin, staff } = await start(t);
    const limit = fake.limit('POST', /\/callback$/, 0, 0.4, { times: 2 });
    const menu = await fake.command(admin, 'setup');
    assert.match(menu.text, /Herald setup/);
    assert.match((await fake.pick(admin, menu, /staff channel/i, [staff])).text, /Saved/);
    assert.equal(limit.denied, 2);
  });

  test('forgets a watched channel that is deleted, also after a restart', async t => {
    const { fake, program, admin, rides, drivers } = await start(t);
    await fake.pick(admin, await fake.command(admin, 'channels', { action: 'add' }), /add/i, [rides, drivers]);
    fake.deleteChannel(rides);
    assert.match((await fake.command(admin, 'channels', { action: 'add' })).text, /1 channel/);
    await program.restart();
    const { text } = await fake.command(admin, 'status');
    assert.ok(!text.includes(rides) && text.includes(drivers), text);
  });
});
