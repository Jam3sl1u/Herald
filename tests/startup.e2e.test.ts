// Runs the real program as its own process and watches it only from outside.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { describe, test, type TestContext } from 'node:test';
import { FakeDiscord, GUILD_ID, until } from './fake-discord.js';

const TOKEN = 'super-secret-token';
const SETTINGS = { DISCORD_BOT_TOKEN: TOKEN, DISCORD_GUILD_ID: GUILD_ID, HERALD_DB_PATH: ':memory:' };

function launch(t: TestContext, file: string, args: string[], settings: NodeJS.ProcessEnv) {
  const child = spawn(process.execPath, ['--import', 'tsx', file, ...args], { env: { PATH: process.env.PATH, ...settings } });
  const run = { child, output: '', code: undefined as number | null | undefined };
  for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { run.output += data; });
  child.on('exit', code => { run.code = code; });
  t.after(() => {
    child.kill('SIGKILL');
    assert.ok(!run.output.includes(TOKEN), 'the token reached the output');
  });
  return run;
}
async function setup(t: TestContext, prepare = (_: FakeDiscord) => {}, settings: NodeJS.ProcessEnv = {}) {
  const fake = await FakeDiscord.start();
  t.after(() => fake.stop());
  prepare(fake);
  return { fake, run: launch(t, 'tests/run-fake.ts', [fake.options.rest.api], { ...SETTINGS, ...settings }) };
}
const isReady = (run: { output: string }) => until(() => run.output.includes('Herald is ready'), 'ready message', 10_000);
const exits = (run: { code: unknown }) => until(() => run.code !== undefined, 'exit', 10_000);

describe('signing in', { concurrency: 4 }, () => {
  test('waits its turn when Discord limits the sign-in, then starts', async t => {
    const { fake, run } = await setup(t, fake => fake.limit('GET', /gateway/, 0, 0.3, { times: 2 }));
    await isReady(run);
    assert.equal(fake.identifies.length, 1);
    assert.equal(run.code, undefined);
  });

  test('sends its token to Discord once, and never prints it', async t => {
    const { fake, run } = await setup(t);
    await isReady(run);
    assert.equal(fake.identifies[0].token, TOKEN);
  });

  test('accepts settings with stray spaces around them, as from a copied file', async t => {
    const { run } = await setup(t, undefined, { DISCORD_BOT_TOKEN: `  ${TOKEN}\n`, DISCORD_GUILD_ID: `\t${GUILD_ID} ` });
    await isReady(run);
  });

  for (const status of [403, 404, 500, 503]) {
    test(`stops with an error, and no secret, when Discord answers ${status}`, async t => {
      const { run } = await setup(t, fake => fake.fail('GET', /gateway/, status, 0));
      await exits(run);
      assert.equal(run.code, 1);
      assert.match(run.output, /could not start/i);
    });
  }

  test('stops with an error when Discord cannot be reached', async t => {
    const fake = await FakeDiscord.start();
    const address = fake.options.rest.api;
    await fake.stop();
    const run = launch(t, 'tests/run-fake.ts', [address], SETTINGS);
    await exits(run);
    assert.equal(run.code, 1);
    assert.match(run.output, /could not start/i);
    assert.ok(!run.output.includes(address));
  });
});

describe('settings', { concurrency: 4 }, () => {
  for (const [name, value] of [['DISCORD_BOT_TOKEN', undefined], ['DISCORD_BOT_TOKEN', '   '], ['DISCORD_GUILD_ID', undefined], ['HERALD_DB_PATH', '']] as const) {
    test(`stops and names ${name} when it is ${JSON.stringify(value)}`, async t => {
      const run = launch(t, 'src/index.ts', [], { ...SETTINGS, [name]: value });
      await exits(run);
      assert.equal(run.code, 1);
      assert.match(run.output, new RegExp(name));
    });
  }
  test('stops when only half of Telegram is set, without showing the half it has', async t => {
    const run = launch(t, 'src/index.ts', [], { ...SETTINGS, TELEGRAM_BOT_TOKEN: '1234:telegram-secret' });
    await exits(run);
    assert.equal(run.code, 1);
    assert.match(run.output, /TELEGRAM_CHAT_ID/);
    assert.ok(!run.output.includes('telegram-secret'));
  });
});

describe('while running', { concurrency: 4 }, () => {
  test('ignores events it does not know, as Discord adds new ones', async t => {
    const { fake, run } = await setup(t);
    await isReady(run);
    for (const name of ['BRAND_NEW_EVENT', 'GUILD_SOMETHING_UPDATE', '']) fake.dispatch(name, { anything: [1, null, { deep: true }] });
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(run.code, undefined);
    run.child.kill('SIGTERM');
    await exits(run);
    assert.equal(run.code, 0);
  });

  test('connects again, with a fresh sign-in, after losing the connection', async t => {
    const { fake, run } = await setup(t);
    await isReady(run);
    fake.drop();
    await until(() => fake.identifies.length === 2, 'the second sign-in', 15_000);
    assert.equal(run.code, undefined);
  });

  for (const signals of [['SIGTERM'], ['SIGINT', 'SIGINT'], ['SIGTERM', 'SIGINT']] as NodeJS.Signals[][]) {
    test(`stops cleanly on ${signals.join(' then ')}`, async t => {
      const { run } = await setup(t);
      await isReady(run);
      for (const signal of signals) run.child.kill(signal);
      await exits(run);
      assert.equal(run.code === 0 || run.code === null, true);
    });
  }
});

describe('stopping when Discord is not answering', { concurrency: 4 }, () => {
  /** systemd waits 90 seconds before it kills a service. */
  async function stopsSoon(run: Awaited<ReturnType<typeof setup>>['run']) {
    run.child.kill('SIGTERM');
    await until(() => run.code !== undefined, `an end to:\n${run.output}`, 8_000);
    assert.equal(run.code, 0, run.output);
    assert.doesNotMatch(run.output, /could not start/i);
  }

  test('before Discord says hello', async t => {
    const { fake, run } = await setup(t, fake => { fake.silent = 'hello'; });
    await until(() => (fake as any).socket, 'a connection', 10_000);
    await stopsSoon(run);
  });
  test('before Discord answers the sign-in', async t => {
    const { fake, run } = await setup(t, fake => { fake.silent = 'ready'; });
    await until(() => fake.identifies.length, 'a sign-in', 10_000);
    fake.silent = undefined;
    await stopsSoon(run);
    assert.doesNotMatch(run.output, /is ready/);
  });
  test('while Herald is reconnecting', async t => {
    const { fake, run } = await setup(t);
    await isReady(run);
    await fake.stop();
    await new Promise(resolve => setTimeout(resolve, 500));
    await stopsSoon(run);
  });
  test('after the network goes silent', async t => {
    const { fake, run } = await setup(t);
    await isReady(run);
    fake.freeze();
    await stopsSoon(run);
  });
});

describe('when Discord ends the connection for good', { concurrency: 4 }, () => {
  const ENDS = [[4004, /code 4004/], [4014, /Message Content Intent/]] as const;
  for (const [code, message] of ENDS) {
    test(`stops with an error that says why (${code})`, async t => {
      const { fake, run } = await setup(t);
      await isReady(run);
      fake.drop(code);
      await exits(run);
      assert.equal(run.code, 1);
      assert.match(run.output, message);
    });
    test(`says why when it happens during sign-in (${code})`, async t => {
      const { fake, run } = await setup(t, fake => { fake.silent = 'ready'; });
      await until(() => fake.identifies.length, 'a sign-in', 10_000);
      fake.drop(code);
      await exits(run);
      assert.equal(run.code, 1);
      assert.match(run.output, message);
      assert.doesNotMatch(run.output, /unknown error/);
    });
  }
});
