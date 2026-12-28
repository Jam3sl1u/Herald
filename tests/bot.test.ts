import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { test } from 'node:test';
import { GatewayIntentBits } from 'discord.js';
import { FakeDiscord, GUILD_ID, until } from './fake-discord.js';

const env = { PATH: process.env.PATH, DISCORD_BOT_TOKEN: 'super-secret-token', DISCORD_GUILD_ID: GUILD_ID, HERALD_DB_PATH: ':memory:' };
function start(file: string, args: string[], environment: NodeJS.ProcessEnv) {
  const child = spawn(process.execPath, ['--import', 'tsx', file, ...args], { env: environment });
  const result = { child, output: '', code: undefined as number | null | undefined };
  for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { result.output += data; });
  child.on('exit', code => { result.code = code; });
  return result;
}

test('signs in, reports ready and stops cleanly on Ctrl+C', async t => {
  const fake = await FakeDiscord.start();
  const run = start('tests/run-fake.ts', [fake.options.rest.api], env);
  t.after(async () => { run.child.kill('SIGKILL'); await fake.stop(); });
  await until(() => run.output.includes('Herald is ready'), 'ready message', 10_000);
  assert.equal(fake.identifies.length, 1);
  assert.equal(fake.identifies[0].intents, GatewayIntentBits.Guilds | GatewayIntentBits.GuildMessages | GatewayIntentBits.MessageContent);
  run.child.kill('SIGINT');
  await until(() => run.code !== undefined, 'exit');
  assert.equal(run.code, 0);
  assert.ok(!run.output.includes('super-secret-token'));
});

test('stops promptly even while Discord is unreachable', async t => {
  const fake = await FakeDiscord.start();
  const run = start('tests/run-fake.ts', [fake.options.rest.api], env);
  t.after(() => run.child.kill('SIGKILL'));
  await until(() => run.output.includes('Herald is ready'), 'ready message', 10_000);
  await fake.stop();
  await new Promise(resolve => setTimeout(resolve, 1_000));
  run.child.kill('SIGTERM');
  await until(() => run.code !== undefined, 'exit', 4_000);
  assert.equal(run.code, 0);
});

test('stops with a clear message when a setting is missing', async () => {
  const run = start('src/index.ts', [], { ...env, DISCORD_BOT_TOKEN: '' });
  await until(() => run.code !== undefined, 'exit', 10_000);
  assert.equal(run.code, 1);
  assert.match(run.output, /Missing environment variable: DISCORD_BOT_TOKEN/);
});

test('stops with an error code, not the token, when Discord refuses the sign-in', async t => {
  const fake = await FakeDiscord.start();
  t.after(() => fake.stop());
  fake.fail('GET', /gateway/, 401, 0);
  const run = start('tests/run-fake.ts', [fake.options.rest.api], env);
  await until(() => run.code !== undefined, 'exit', 10_000);
  assert.equal(run.code, 1);
  assert.match(run.output, /could not start/i);
  assert.ok(!run.output.includes('super-secret-token'));
});

test('stops when Herald is not in the configured server', async t => {
  const fake = await FakeDiscord.start();
  t.after(() => fake.stop());
  const run = start('tests/run-fake.ts', [fake.options.rest.api], { ...env, DISCORD_GUILD_ID: '111111111111111111' });
  await until(() => run.code !== undefined, 'exit', 10_000);
  assert.equal(run.code, 1);
  assert.match(run.output, /not in the server set by DISCORD_GUILD_ID/);
});

for (const [code, message] of [[4004, /code 4004/], [4014, /Message Content Intent/]] as const) {
  test(`stops with an error when Discord ends the connection for good (${code})`, async t => {
    const fake = await FakeDiscord.start();
    const run = start('tests/run-fake.ts', [fake.options.rest.api], env);
    t.after(async () => { run.child.kill('SIGKILL'); await fake.stop(); });
    await until(() => run.output.includes('Herald is ready'), 'ready message', 10_000);
    fake.drop(code);
    await until(() => run.code !== undefined, 'exit', 10_000);
    assert.equal(run.code, 1);
    assert.match(run.output, message);
  });
}
