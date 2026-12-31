import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { FakeDiscord, GUILD_ID, until } from './fake-discord.js';

const TOKEN = 'super-secret-token';

/** The real program as its own process, with its own database file. Tests see only its output and what it does on Discord. */
export class Program {
  output = '';
  private child!: ChildProcess;
  private exited!: Promise<number | null>;
  private ahead = 0;
  readonly folder = mkdtempSync(join(tmpdir(), 'herald-'));

  constructor(private readonly fake: FakeDiscord, private readonly settings: NodeJS.ProcessEnv) {
    fake.now = () => Date.now() + this.ahead;
  }

  async start() {
    const from = this.output.length;
    this.child = spawn(process.execPath, ['--import', 'tsx', 'tests/run-fake.ts', this.fake.options.rest.api], {
      env: { PATH: process.env.PATH, DISCORD_BOT_TOKEN: TOKEN, DISCORD_GUILD_ID: GUILD_ID, HERALD_DB_PATH: join(this.folder, 'herald.db'), TEST_MINUTE_MS: '50', ...this.settings },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    for (const stream of [this.child.stdout!, this.child.stderr!]) stream.on('data', data => { this.output += data; });
    this.exited = new Promise(resolve => this.child.once('close', resolve));
    this.child.send({ ahead: this.ahead });
    await until(() => this.output.includes('Herald is ready', from) || this.child.exitCode !== null, 'Herald to be ready', 15_000);
    assert.equal(this.child.exitCode, null, `Herald did not start:\n${this.output}`);
  }
  /** Stops it as systemd would, and checks that it ends well. */
  async stop() {
    this.child.kill('SIGTERM');
    assert.equal(await this.exited, 0, `Herald did not stop cleanly:\n${this.output}`);
  }
  /** Ends it at once, as a crash or power cut would. */
  async kill() {
    this.child.kill('SIGKILL');
    await this.exited;
  }
  async restart() {
    await this.stop();
    await this.start();
  }
  /** Moves the clock forward, for Herald and for Discord. Await it before posting something that must get the new time. */
  async advance(ms: number) {
    this.ahead += ms;
    if (!this.child.connected) return;
    const { ahead, child } = this;
    const changed = new Promise<void>(resolve => child.on('message', got => { if (got === ahead) resolve(); }));
    child.send({ ahead });
    await Promise.race([changed, this.exited]);
  }
}

/** Starts the real program. Fails if it logs an error (unless expected), the token, anyone's name or any of `secrets`. */
export async function startProgram<T extends object>(t: TestContext, prepare: (fake: FakeDiscord) => T, { settings = {} as NodeJS.ProcessEnv, expectErrors = false, secrets = [] as string[] } = {}) {
  const fake = await FakeDiscord.start();
  const program = new Program(fake, settings);
  const world = prepare(fake);
  t.after(async () => {
    await program.kill();
    await fake.stop();
    rmSync(program.folder, { recursive: true, force: true });
    for (const secret of [TOKEN, ...fake.names(), ...secrets]) assert.ok(!program.output.includes(secret), `"${secret}" reached the output:\n${program.output}`);
    if (!expectErrors) assert.doesNotMatch(program.output, /error/i);
  });
  await program.start();
  return { fake, program, ...world };
}
