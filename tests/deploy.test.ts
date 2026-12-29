import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, test, type TestContext } from 'node:test';

// The scripts change /opt and system services, so tests/deploy.sh runs them whole on a throwaway machine.
// These check single functions with stand-ins for the commands they call.

/** Runs part of common.sh. `commands` are stand-ins, written in shell. */
function shell(t: TestContext, script: string, commands: Record<string, string> = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'herald-deploy-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  for (const [name, body] of Object.entries(commands)) {
    writeFileSync(join(folder, name), `#!/bin/bash\n${body}\n`);
    chmodSync(join(folder, name), 0o755);
  }
  for (const name of ['readlink', 'bash', 'env']) if (!commands[name]) symlinkSync(existsSync(`/usr/bin/${name}`) ? `/usr/bin/${name}` : `/bin/${name}`, join(folder, name));
  const { status, stdout, stderr } = spawnSync('/bin/bash', ['-c', `set -euo pipefail\nsource ${resolve('deploy/common.sh')}\n${script}`], { env: { PATH: folder, FOLDER: folder }, encoding: 'utf8', timeout: 20_000 });
  return { status, stdout, stderr, folder };
}
/** A stand-in for Node that has this version and runs its real check with it. */
const nodeOf = (version: string) => `if [[ $1 == --version ]]; then echo v${version}; else exec ${process.execPath} -e "Object.defineProperty(process, 'versions', { value: { node: '${version}' } }); $2"; fi`;

describe('finding Node', () => {
  for (const version of ['22.14.0', '22.20.1', '23.0.0', '24.1.0', '100.0.0']) test(`accepts ${version}`, t => {
    const { status, stdout, folder } = shell(t, 'find_node', { node: nodeOf(version) });
    assert.deepEqual([status, stdout.trim()], [0, join(folder, 'node')]);
  });
  for (const version of ['22.13.9', '22.2.0', '20.18.0', '18.0.0', '9.99.0']) test(`refuses ${version}`, t => {
    const { status, stderr } = shell(t, 'find_node', { node: nodeOf(version) });
    assert.equal(status, 1);
    assert.match(stderr, new RegExp(`Node v${version} is too old`));
  });
  test('says so when Node is missing', t => {
    // Some versions of readlink answer with the current folder when given nothing.
    const { status, stderr } = shell(t, 'find_node', { readlink: 'echo "$FOLDER"' });
    assert.equal(status, 1);
    assert.match(stderr, /Node isn't installed/);
  });
});

describe('checking that Herald started', () => {
  const quick = { sleep: ':' };
  const service = (run: string, active = 'true') => `case $1 in show) ${run} ;; is-active) ${active} ;; esac`;

  test('succeeds once it reports ready', t => {
    const { status, stdout } = shell(t, 'restart_and_check', { ...quick, systemctl: service('echo one'), journalctl: 'echo "Herald is ready."' });
    assert.deepEqual([status, stdout.trim()], [0, 'Herald is ready.']);
  });
  test('waits for a slow start', t => {
    const { status } = shell(t, 'restart_and_check', { ...quick, systemctl: service('echo one'), journalctl: 'echo x >>"$FOLDER/looks"; mapfile -t looks <"$FOLDER/looks"; if ((${#looks[@]} > 20)); then echo "Herald is ready."; fi' });
    assert.equal(status, 0);
  });
  test('fails when it never gets ready, and shows its last messages', t => {
    const { status, stderr } = shell(t, 'restart_and_check', { ...quick, systemctl: service('echo one'), journalctl: 'echo "Bad token."' });
    assert.equal(status, 1);
    assert.match(stderr, /did not start[^]*Bad token/);
  });
  test('fails when it crashes and systemd starts it again', t => {
    const { status } = shell(t, 'restart_and_check', { ...quick, systemctl: service('echo x >>"$FOLDER/runs"; mapfile -t runs <"$FOLDER/runs"; echo "run ${#runs[@]}"'), journalctl: 'echo starting' });
    assert.equal(status, 1);
  });
  test('fails at once when it stays stopped', t => {
    const { status, folder } = shell(t, 'restart_and_check', { ...quick, systemctl: service('echo one', 'false'), journalctl: 'echo x >>"$FOLDER/looks"' });
    assert.equal(status, 1);
    // One look, and one for the last messages.
    assert.equal(readFileSync(join(folder, 'looks'), 'utf8').trim().split('\n').length, 2);
  });
});

test('both scripts refuse to run without sudo, and change nothing', { skip: process.getuid?.() === 0 ? 'needs a normal user' : false }, () => {
  for (const script of ['install.sh', 'update.sh']) {
    const { status, stderr } = spawnSync(`deploy/${script}`, { encoding: 'utf8' });
    assert.equal(status, 1);
    assert.match(stderr, /Run this with sudo/);
  }
});

test('every setting Herald reads is in the example file, without a value that looks real', () => {
  const example = readFileSync('.env.example', 'utf8');
  const names = [...readFileSync('src/config.ts', 'utf8').matchAll(/'([A-Z]+_[A-Z_]+)'/g)].map(([, name]) => name);
  assert.ok(names.length >= 4);
  for (const name of names) assert.match(example, new RegExp(`^#? ?${name}=`, 'm'), name);
  assert.doesNotMatch(example, /(TOKEN|CHAT_ID)=\S{6,}/);
});

test('the service runs the real program, unprivileged, with its settings from outside the repository', () => {
  const unit = readFileSync('deploy/herald.service', 'utf8');
  assert.ok(existsSync(/ExecStart=@NODE@ --import tsx (\S+)/.exec(unit)![1]));
  assert.match(unit, /^User=herald$/m);
  assert.match(unit, /^EnvironmentFile=\/etc\/herald\.env$/m);
  assert.doesNotMatch(unit, /TOKEN/);
});

test('restarts slowly enough for Discord, on every version of systemd', () => {
  const unit = readFileSync('deploy/herald.service', 'utf8');
  const wait = Number(/^RestartSec=(\d+)$/m.exec(unit)![1]);
  assert.ok(86_400 / wait < 1000, 'Discord allows 1,000 sign-ins a day');
  assert.doesNotMatch(unit, /RestartSteps|RestartMaxDelaySec/, 'older versions ignore these');
});
