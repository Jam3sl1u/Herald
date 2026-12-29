import assert from 'node:assert/strict';
import { describe, test, type TestContext } from 'node:test';
import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { GUILD_ID, until } from './fake-discord.js';
import { startHerald } from './harness.js';

const setup = (t: TestContext, options = {}) => startHerald(t, fake => ({
  admin: fake.member('Admin', { manageServer: true }), sam: fake.member('Sam'), alex: fake.member('Alex'),
  staffRole: fake.role('Staff'), mediaRole: fake.role('Media'),
  rides: fake.channel('rides'), drivers: fake.channel('drivers'), staff: fake.channel('staff', { hideFrom: [GUILD_ID] }),
}), options);

test('registers its commands in the server only, for Manage Server', async t => {
  const { fake } = await setup(t);
  assert.ok(fake.commands.some(c => c.name === 'herald'));
  assert.equal(fake.commands.find(c => c.name === 'herald').default_member_permissions, String(PermissionFlagsBits.ManageGuild));
  assert.equal(fake.sent('PUT', /^\/applications\/\d+\/commands/).length, 0);
});

test('refuses every command and menu without Manage Server', async t => {
  const { fake, store, admin, sam, rides } = await setup(t);
  for (const [name, options] of [['setup', {}], ['channels', { action: 'add' }], ['status', {}]] as const) {
    const reply = await fake.command(sam, name, options);
    assert.match(reply.text, /Manage Server/);
    assert.ok(reply.isPrivate);
  }
  const menu = await fake.command(admin, 'channels', { action: 'add' });
  await fake.pick(sam, menu, /add/i, [rides]);
  assert.deepEqual(store.watched(), []);
});

describe('/herald setup', () => {
  test('saves each choice right away and keeps the rest', async t => {
    const { fake, store, admin, sam, alex, staffRole, mediaRole, staff } = await setup(t);
    let menu = await fake.command(admin, 'setup');
    assert.ok(menu.isPrivate);
    menu = await fake.pick(admin, menu, /staff channel/i, [staff]);
    menu = await fake.pick(admin, menu, /staff roles/i, [staffRole]);
    menu = await fake.pick(admin, menu, /media roles/i, [mediaRole, staffRole]);
    menu = await fake.pick(admin, menu, /trusted roles/i, [mediaRole]);
    menu = await fake.pick(admin, menu, /admin list/i, [sam.id, alex.id]);
    assert.deepEqual([store.get('staffChannelId'), store.get('staffRoles'), store.get('mediaRoles'), store.get('trustedRoles'), store.get('admins')],
      [staff, [staffRole], [mediaRole, staffRole], [mediaRole], [sam.id, alex.id]]);
    assert.match(menu.text, new RegExp(`<@${sam.id}>`));

    const again = await fake.command(admin, 'setup');
    await fake.pick(admin, again, /admin list/i, [alex.id]);
    assert.deepEqual(store.get('admins'), [alex.id]);
    assert.deepEqual(store.get('staffRoles'), [staffRole]);
    await fake.pick(admin, again, /admin list/i, []);
    assert.deepEqual(store.get('admins'), []);
  });

  test('leaves bots off the admin list and says so', async t => {
    const { fake, store, admin, sam } = await setup(t);
    const chariot = fake.member('Chariot', { bot: true });
    const result = await fake.pick(admin, await fake.command(admin, 'setup'), /admin list/i, [sam.id, chariot.id]);
    assert.deepEqual(store.get('admins'), [sam.id]);
    assert.match(result.text, /bots/i);
  });

  test('stops watching a channel that becomes the staff channel', async t => {
    const { fake, store, admin, rides, drivers } = await setup(t);
    store.watch([rides, drivers]);
    const result = await fake.pick(admin, await fake.command(admin, 'setup'), /staff channel/i, [rides]);
    assert.deepEqual(store.watched(), [drivers]);
    assert.match(result.text, /no longer watched/i);
  });

  test('still opens after a chosen role is deleted', async t => {
    const { fake, store, admin, staffRole, bot } = await setup(t);
    store.set('staffRoles', [staffRole]);
    fake.deleteRole(staffRole);
    await until(() => !bot.client.guilds.cache.get(GUILD_ID)!.roles.cache.has(staffRole), 'role removal');
    const menu = await fake.command(admin, 'setup');
    assert.ok(!JSON.stringify(menu.message.components).includes(staffRole));
  });
});

describe('/herald channels', () => {
  test('adds and removes more than 25 channels in total', async t => {
    const { fake, store, admin } = await setup(t);
    const many = Array.from({ length: 30 }, (_, i) => fake.channel(`room-${i}`));
    const add = await fake.command(admin, 'channels', { action: 'add' });
    await fake.pick(admin, add, /add/i, many.slice(0, 25));
    await fake.pick(admin, add, /add/i, many.slice(20));
    assert.deepEqual(store.watched(), many);
    const remove = await fake.command(admin, 'channels', { action: 'remove' });
    const result = await fake.pick(admin, remove, /remove/i, many.slice(0, 5));
    assert.deepEqual(store.watched(), many.slice(5));
    assert.match(result.text, /25 channels/);
    assert.ok(result.isPrivate);
  });

  test('refuses the staff channel but adds the others', async t => {
    const { fake, store, admin, rides, staff } = await setup(t);
    store.set('staffChannelId', staff);
    const result = await fake.pick(admin, await fake.command(admin, 'channels', { action: 'add' }), /add/i, [rides, staff]);
    assert.deepEqual(store.watched(), [rides]);
    assert.match(result.text, /staff channel/i);
  });

  test('stops watching a channel that is deleted', async t => {
    const { fake, store, rides, drivers } = await setup(t);
    store.watch([rides, drivers]);
    fake.deleteChannel(rides);
    await until(() => store.watched().length === 1, 'channel to be dropped');
    assert.deepEqual(store.watched(), [drivers]);
  });
});

describe('/herald status', () => {
  test('reports no problems when everything is set', async t => {
    const { fake, store, admin, sam, staffRole, mediaRole, rides, staff } = await setup(t);
    const helper = fake.member('Helper', { roles: [staffRole] });
    const open = fake.channel('open-staff');
    store.set('staffChannelId', open); store.set('staffRoles', [staffRole]); store.set('mediaRoles', [mediaRole]); store.set('admins', [helper.id]);
    store.watch([rides]);
    await until(async () => (await fake.command(admin, 'status')).text.includes('No problems'), 'a clean status');
    const { text, isPrivate } = await fake.command(admin, 'status');
    assert.ok(isPrivate);
    assert.match(text, new RegExp(`<#${rides}>`));
    assert.match(text, /Trial mode: on/);
    assert.match(text, /Telegram: not set up/);
    assert.ok(!text.includes(sam.id) && !text.includes(staff));
  });

  test('lists what is missing on a fresh install', async t => {
    const { fake, admin } = await setup(t);
    const { text } = await fake.command(admin, 'status');
    for (const problem of [/no staff channel/i, /no channels are watched/i, /no staff or media roles/i, /admin list is empty/i]) assert.match(text, problem);
  });

  test('names missing permissions for each channel', async t => {
    const { fake, store, admin, bot } = await setup(t);
    const locked = fake.channel('locked', { denyBot: PermissionFlagsBits.ManageMessages | PermissionFlagsBits.ReadMessageHistory });
    const quiet = fake.channel('quiet-staff', { denyBot: PermissionFlagsBits.MentionEveryone });
    await until(() => bot.client.channels.cache.has(quiet), 'channels');
    store.watch([locked]); store.set('staffChannelId', quiet);
    const { text } = await fake.command(admin, 'status');
    assert.match(text, new RegExp(`<#${locked}>.*Manage Messages.*Read Message History|<#${locked}>.*Read Message History.*Manage Messages`));
    assert.match(text, new RegExp(`<#${quiet}>.*Mention Everyone`));
  });

  test('flags an admin who left or cannot see the staff channel', async t => {
    const { fake, store, admin, sam, alex, staff } = await setup(t);
    store.set('staffChannelId', staff); store.set('admins', [sam.id, alex.id]);
    alex.left = true;
    const { text } = await fake.command(admin, 'status');
    assert.match(text, new RegExp(`<@${sam.id}> can't see`));
    assert.match(text, new RegExp(`<@${alex.id}> left`));
  });

  test('notices an admin who left after using Herald', async t => {
    const { fake, store, admin } = await setup(t);
    store.set('admins', [admin.id]);
    await fake.command(admin, 'status');
    admin.left = true;
    assert.match((await fake.command(admin, 'status')).text, new RegExp(`<@${admin.id}> left`));
  });

  test('flags a deleted role', async t => {
    const { fake, store, admin } = await setup(t);
    store.set('staffRoles', ['123456789012345678']);
    assert.match((await fake.command(admin, 'status')).text, /role.*no longer exists/i);
  });

  test('splits a very long list instead of failing', async t => {
    const { fake, store, admin } = await setup(t);
    const many = Array.from({ length: 150 }, (_, i) => fake.channel(`room-${i}`));
    store.watch(many);
    const reply = await fake.command(admin, 'status');
    await until(() => many.every(id => reply.text.includes(id)), 'every channel to be listed');
    assert.ok(reply.isPrivate && reply.followUps.length > 0);
  });
});

test('says something went wrong instead of staying silent, and logs no private data', async t => {
  const { fake, store, admin, errors } = await setup(t, { expectErrors: true });
  t.mock.method(store, 'watched', () => { throw new Error('secret words'); });
  const reply = await fake.command(admin, 'status');
  assert.match(reply.text, /something went wrong/i);
  assert.ok(errors.length > 0 && !errors.join().includes('secret'));
});

test('watches announcement and forum channels too', async t => {
  const { fake, admin } = await setup(t);
  const menu = (await fake.command(admin, 'channels', { action: 'add' })).message.components[0].components[0];
  assert.deepEqual(menu.channel_types, [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum]);
});
