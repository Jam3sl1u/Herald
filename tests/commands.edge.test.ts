import assert from 'node:assert/strict';
import { describe, test, type TestContext } from 'node:test';
import { ChannelType } from 'discord.js';
import { pages } from '../src/text.js';
import { GUILD_ID, until } from './fake-discord.js';
import { startHerald } from './harness.js';
import { manyTimes, Random } from './random.js';

const setup = (t: TestContext, options = {}) => startHerald(t, fake => ({
  admin: fake.member('Admin', { manageServer: true }), sam: fake.member('Sam'),
  rides: fake.channel('rides'), drivers: fake.channel('drivers'), staff: fake.channel('staff', { hideFrom: [GUILD_ID] }),
}), options);

describe('a large server', () => {
  test('/herald setup still opens with 25 roles in every list and 25 admins', async t => {
    const { fake, store, admin } = await setup(t);
    const [staffRoles, mediaRoles, trustedRoles] = ['s', 'm', 't'].map(name => Array.from({ length: 25 }, (_, i) => fake.role(`${name}${i}`)));
    const admins = Array.from({ length: 25 }, (_, i) => fake.member(`Person${i}`).id);
    let menu = await fake.command(admin, 'setup');
    menu = await fake.pick(admin, menu, /staff roles/i, staffRoles);
    menu = await fake.pick(admin, menu, /media roles/i, mediaRoles);
    menu = await fake.pick(admin, menu, /trusted roles/i, trustedRoles);
    menu = await fake.pick(admin, menu, /admin list/i, admins);
    assert.match(menu.text, /and 15 more/);
    assert.deepEqual([store.get('staffRoles').length, store.get('mediaRoles').length, store.get('trustedRoles').length, store.get('admins').length], [25, 25, 25, 25]);
    assert.match((await fake.command(admin, 'setup')).text, /Herald setup/);
    const status = await fake.command(admin, 'status');
    await until(() => [...staffRoles, ...admins].every(id => status.text.includes(id)), 'the status to list everyone');
  });

  test('counts every channel when hundreds are watched', async t => {
    const { fake, store, admin } = await setup(t);
    store.watch(Array.from({ length: 480 }, (_, i) => fake.channel(`c${i}`)));
    assert.match((await fake.command(admin, 'channels', { action: 'add' })).text, /480 channels/);
    const status = await fake.command(admin, 'status');
    await until(() => store.watched().every(id => status.text.includes(id)), 'every channel to be listed');
  });
});

describe('menus and buttons nobody should be able to use', () => {
  test('ones Herald does not know change nothing', async t => {
    const { fake, store, admin, rides } = await setup(t, { expectErrors: true });
    const menu = await fake.command(admin, 'setup');
    for (const id of ['setup:', 'setup:points', 'setup:trial', 'setup:__proto__', 'setup:constructor', 'nope', 'nope:1:2:3', ':', ' ']) {
      const before = JSON.stringify(store.db.prepare('SELECT * FROM settings').all());
      fake.dispatch('INTERACTION_CREATE', {
        id: fake.id(), application_id: '1', type: 3, token: 'forged', version: 1, guild_id: GUILD_ID, channel_id: rides, channel: { id: rides, type: 0 }, locale: 'en-US', guild_locale: 'en-US', app_permissions: '0', entitlements: [], authorizing_integration_owners: {}, guild: { id: GUILD_ID, locale: 'en-US', features: [] },
        member: { user: { id: admin.id, username: 'Admin', discriminator: '0', avatar: null }, roles: [], joined_at: '2020-01-01T00:00:00.000Z', permissions: '32', deaf: false, mute: false, flags: 0 },
        data: { custom_id: id, component_type: 3, values: ['1'] }, message: menu.message,
      });
      await fake.command(admin, 'setup');
      assert.equal(JSON.stringify(store.db.prepare('SELECT * FROM settings').all()), before, id);
    }
    assert.deepEqual(store.watched(), []);
  });

  test('a command from another server is ignored', async t => {
    const { fake, admin } = await setup(t);
    const before = fake.requests.length;
    fake.dispatch('INTERACTION_CREATE', { id: fake.id(), application_id: '1', type: 2, token: 'elsewhere', version: 1, guild_id: '123', channel_id: '5', locale: 'en-US', entitlements: [], authorizing_integration_owners: {}, app_permissions: '0', member: { user: { id: '7', username: 'x', discriminator: '0', avatar: null }, roles: [], permissions: '32', joined_at: null, deaf: false, mute: false, flags: 0 }, data: { id: '1', name: 'herald', type: 1, options: [{ name: 'setup', type: 1 }] } });
    await fake.command(admin, 'setup');
    assert.equal(fake.requests.slice(before).filter(r => r.path.includes('elsewhere')).length, 0);
  });
});

describe('any order of choices', () => {
  for (const seed of [1, 2, 3, 4, 5]) test(`ends with what was last picked (seed ${seed})`, async t => {
    const random = new Random(seed);
    const { fake, store, admin, rides, drivers, staff } = await setup(t);
    const ids = [rides, drivers, staff];
    let staffChannel: string | null = null, watched = new Set<string>();
    for (let i = 0; i < 25; i++) {
      const some = ids.filter(() => random.chance(0.5));
      if (random.chance(0.4)) {
        staffChannel = random.pick(ids);
        watched.delete(staffChannel);
        await fake.pick(admin, await fake.command(admin, 'setup'), /staff channel/i, [staffChannel]);
      } else if (some.length) {
        const action = random.pick(['add', 'remove']);
        await fake.pick(admin, await fake.command(admin, 'channels', { action }), new RegExp(action, 'i'), some);
        for (const id of some) if (action === 'remove') watched.delete(id); else if (id !== staffChannel) watched.add(id);
      }
      assert.equal(store.get('staffChannelId'), staffChannel);
      assert.deepEqual(store.watched().sort(), [...watched].sort());
    }
  });

  test('two people changing settings at once both succeed', async t => {
    const { fake, store, admin, sam, staff, rides, drivers } = await setup(t);
    const other = fake.member('Other', { manageServer: true });
    const [mine, theirs] = await Promise.all([fake.command(admin, 'setup'), fake.command(other, 'setup')]);
    const [add, addMore] = await Promise.all([fake.command(admin, 'channels', { action: 'add' }), fake.command(other, 'channels', { action: 'add' })]);
    await Promise.all([fake.pick(admin, mine, /staff channel/i, [staff]), fake.pick(other, theirs, /admin list/i, [sam.id]), fake.pick(admin, add, /add/i, [rides]), fake.pick(other, addMore, /add/i, [drivers, rides])]);
    assert.deepEqual([store.get('staffChannelId'), store.get('admins'), store.watched().sort()], [staff, [sam.id], [rides, drivers].sort()]);
  });

  test('a voice channel cannot be watched, but a forum can', async t => {
    const { fake, admin } = await setup(t);
    const menu = (await fake.command(admin, 'channels', { action: 'add' })).message.components[0].components[0];
    assert.ok(menu.channel_types.includes(ChannelType.GuildForum));
    assert.ok(!menu.channel_types.includes(ChannelType.GuildVoice));
  });
});

test('pages keep every character, in order, within the limit', () => manyTimes(500, random => {
  const lines = Array.from({ length: random.int(0, 12) }, () => random.text(random.pick([0, 5, 60])));
  const limit = random.int(2, 80), result = pages(lines, limit);
  for (const page of result) assert.ok(page.length <= limit, `${page.length} > ${limit}`);
  assert.equal(result.join('').replaceAll('\n', ''), lines.join('').replaceAll('\n', ''));
}));
