import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, test, type TestContext } from 'node:test';
import { entry, replaceChangelog, writeChangelog, type PullRequest } from '../scripts/changelog.js';

const START = '<!-- changelog:start -->';
const END = '<!-- changelog:end -->';
const pull = (number: number, title: string, mergedAt = '2026-12-30T20:00:00Z', more: Partial<PullRequest> = {}): PullRequest =>
  ({ number, title, mergedAt, url: `https://example.com/pull/${number}`, commit: 'none', base: 'main', ...more });

describe('one entry', () => {
  for (const [title, expected] of [
    ['feat: claim and hand back alerts', '**Added:** claim and hand back alerts'],
    ['feat: add word lists', '**Added:** word lists'],
    ['fix: fix a crash', '**Fixed:** a crash'],
    ['fix(links): stop calling files sites', '**Fixed:** stop calling files sites'],
    ['feat!: address book', '**Added:** address book'],
    ['FEAT: Loud', '**Added:** Loud'],
    ['docs: explain setup', '**Changed:** explain setup'],
    ['Tidy the code', '**Changed:** Tidy the code'],
    ['Note: keep this', '**Changed:** Note: keep this'],
    ['Revert "feat: claims"', '**Changed:** Revert "feat: claims"'],
  ]) test(title, () => assert.equal(entry(pull(7, title)), `- ${expected} ([#7](https://example.com/pull/7))`));

  test('shows a title as text, not as formatting, links or HTML', () => {
    assert.match(entry(pull(1, 'fix: a_b *c* [x](http://y) <img> \\')), /a\\_b \\\*c\\\* \\\[x\\\]\(http:\/\/y\) \\<img> \\\\ \(\[#1\]/);
  });
  test('keeps code as code', () => assert.match(entry(pull(1, 'fix: read `a_b` in a_b')), /read `a_b` in a\\_b/));
});

describe('the list', () => {
  test('puts the newest day first, and each day in the order it was merged', () => {
    const text = writeChangelog([
      pull(3, 'fix: c', '2026-12-31T20:00:00Z'),
      pull(2, 'feat: b', '2026-12-30T21:00:00Z'),
      pull(1, 'feat: a', '2026-12-30T20:00:00Z'),
    ]);
    assert.deepEqual(text.match(/^### .*|#\d/gm), ['### December 31, 2026', '#3', '### December 30, 2026', '#1', '#2']);
  });
  test('uses Pacific dates, in winter and summer', () => {
    const day = (at: string) => /### (.*)/.exec(writeChangelog([pull(1, 'x', at)]))![1];
    assert.equal(day('2027-01-01T07:59:59Z'), 'December 31, 2026');
    assert.equal(day('2027-01-01T08:00:00Z'), 'January 1, 2027');
    assert.equal(day('2027-07-01T06:59:59Z'), 'June 30, 2027');
    assert.equal(day('2027-07-01T07:00:00Z'), 'July 1, 2027');
  });
  test('orders pull requests merged in the same second by number', () => {
    assert.deepEqual(writeChangelog([pull(10, 'b'), pull(9, 'a')]).match(/#\d+/g), ['#9', '#10']);
  });
});

describe('placing it in the README', () => {
  const readme = `# Herald\n\n${START}\nold\n${END}\n\nAfter\n`;
  test('changes only what is between the markers', () => {
    assert.equal(replaceChangelog(readme, 'new'), `# Herald\n\n${START}\nnew\n${END}\n\nAfter\n`);
  });
  test('gives the same result twice, even for a title that holds a marker or a $', () => {
    const list = writeChangelog([pull(1, `fix: \`${END}\` and $& and $1`)]);
    const once = replaceChangelog(readme, list);
    assert.ok(once.includes('$& and $1'));
    assert.equal(replaceChangelog(once, list), once);
  });
  for (const broken of ['# Herald', START, END, `${END}\n${START}`]) test(`refuses ${JSON.stringify(broken)}`, () => {
    assert.throws(() => replaceChangelog(broken, 'new'), /markers/);
  });
  test("Herald's own README has them", () => assert.ok(replaceChangelog(readFileSync('README.md', 'utf8'), 'new')));
});

/** A repository with a remote, a stand-in for GitHub's CLI, and the real script. */
function repository(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'herald-changelog-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const [work, bin, remote] = ['work', 'bin', 'remote.git'].map(name => join(folder, name));
  mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), '#!/bin/bash\n[[ -z ${GH_FAILS:-} ]] || { echo "HTTP 502" >&2; exit 1; }\neval "${BEFORE_PUSH:-}"\ncat "$PULLS"\n');
  chmodSync(join(bin, 'gh'), 0o755);
  const who = { GIT_AUTHOR_NAME: 'Owner', GIT_AUTHOR_EMAIL: 'owner@example.com', GIT_COMMITTER_NAME: 'Owner', GIT_COMMITTER_EMAIL: 'owner@example.com' };
  const env = { ...process.env, ...who, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', PATH: `${bin}:${process.env.PATH}`, PULLS: join(folder, 'pulls'), WORK: work };
  const git = (...args: string[]) => execFileSync('git', ['-C', work, ...args], { env, encoding: 'utf8', stdio: 'pipe' }).trim();
  execFileSync('git', ['init', '--quiet', '--bare', '-b', 'main', remote], { env });
  execFileSync('git', ['init', '--quiet', '-b', 'main', work], { env });
  git('remote', 'add', 'origin', remote);
  mkdirSync(join(work, 'scripts'));
  cpSync('scripts/changelog.ts', join(work, 'scripts/changelog.ts'));
  writeFileSync(join(work, 'package.json'), '{"type":"module"}');
  writeFileSync(join(work, 'README.md'), `# Herald\n\n${START}\n${END}\n`);
  git('add', '.');
  git('commit', '--quiet', '-m', 'First');
  git('push', '--quiet', 'origin', 'main');
  return {
    git,
    published: () => git('show', 'origin/main:README.md'),
    subjects: () => git('ls-remote', 'origin', 'main') && git('log', '--format=%s', 'origin/main').split('\n'),
    run(pulls: PullRequest[], more: Record<string, string> = {}) {
      writeFileSync(env.PULLS, pulls.map(item => `${JSON.stringify(item)}\n`).join(''));
      const result = spawnSync(process.execPath, ['--experimental-strip-types', 'scripts/changelog.ts'], { cwd: work, env: { ...env, ...more }, encoding: 'utf8', timeout: 30_000 });
      git('fetch', '--quiet', 'origin');
      return result;
    },
  };
}

describe('running it', () => {
  test('publishes the list in one commit, credited only to the owner', t => {
    const { run, published, git, subjects } = repository(t);
    const { status, stderr } = run([pull(1, 'feat: a')]);
    assert.equal(status, 0, stderr);
    assert.match(published(), /\*\*Added:\*\* a/);
    assert.deepEqual(subjects(), ['docs: update the changelog', 'First']);
    assert.equal(git('log', '-1', '--format=%an %ae %cn %ce|%b', 'origin/main'), 'Owner owner@example.com Owner owner@example.com|');
    assert.equal(git('diff', '--name-only', 'origin/main~', 'origin/main'), 'README.md');
  });
  test('adds no commit when nothing is new', t => {
    const { run, subjects } = repository(t);
    run([pull(1, 'feat: a')]);
    assert.equal(run([pull(1, 'feat: a')]).status, 0);
    assert.equal(subjects().length, 2);
  });
  test('lists a stacked pull request only once its changes are in main', t => {
    const { run, published, git } = repository(t);
    git('switch', '--quiet', '-c', 'stack');
    git('commit', '--quiet', '--allow-empty', '-m', 'Stacked');
    const stacked = pull(2, 'feat: stacked', undefined, { base: 'issue-1', commit: git('rev-parse', 'HEAD') });
    git('switch', '--quiet', 'main');
    run([pull(1, 'feat: a'), stacked]);
    assert.doesNotMatch(published(), /stacked/);
    git('merge', '--quiet', '--no-ff', '-m', 'Merge', 'stack');
    git('push', '--quiet', 'origin', 'main');
    run([pull(1, 'feat: a'), stacked]);
    assert.match(published(), /stacked/);
  });
  test('changes nothing when GitHub is down', t => {
    const { run, published, subjects } = repository(t);
    run([pull(1, 'feat: a')]);
    assert.notEqual(run([], { GH_FAILS: '1' }).status, 0);
    assert.match(published(), /\*\*Added:\*\* a/);
    assert.equal(subjects().length, 2);
  });
  test('leaves it to the next run when main moved meanwhile', t => {
    const { run, subjects } = repository(t);
    const other = 'git clone -q "$WORK/../remote.git" "$WORK/../other" && git -C "$WORK/../other" commit -q --allow-empty -m Newer && git -C "$WORK/../other" push -q origin main';
    const { status, stdout, stderr } = run([pull(1, 'feat: a')], { BEFORE_PUSH: other });
    assert.equal(status, 0, stderr);
    assert.match(stdout, /next run/);
    assert.deepEqual(subjects(), ['Newer', 'First']);
  });
  test('fails when it is not allowed to push', t => {
    const { run, git, subjects } = repository(t);
    const hook = join(git('remote', 'get-url', 'origin'), 'hooks/pre-receive');
    writeFileSync(hook, '#!/bin/sh\nexit 1\n');
    chmodSync(hook, 0o755);
    assert.notEqual(run([pull(1, 'feat: a')]).status, 0);
    assert.deepEqual(subjects(), ['First']);
  });
});

describe('the workflow', () => {
  const workflow = readFileSync('.github/workflows/changelog.yml', 'utf8');
  test('runs a script that exists', () => {
    const script = /run: node --experimental-strip-types (\S+)/.exec(workflow)![1];
    assert.ok(readFileSync(resolve(script), 'utf8'));
  });
  test('can write only to the repository, and never runs for unmerged code', () => {
    assert.deepEqual(workflow.match(/^ +[\w-]+: write$/gm), ['  contents: write']);
    assert.doesNotMatch(workflow, /pull_request/);
  });
});
