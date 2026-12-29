// Rebuilds the README's changelog from the merged pull requests, then commits and pushes it to main.
// GitHub Actions runs this after every merge. It uses no packages, because it runs with permission to push.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export interface PullRequest {
  number: number;
  title: string;
  url: string;
  mergedAt: string;
  /** The commit it was merged as. */
  commit: string;
  base: string;
}

const START = '<!-- changelog:start -->';
const END = '<!-- changelog:end -->';
const PULLS = '.[] | select(.merged_at) | {number, title, url: .html_url, mergedAt: .merged_at, commit: .merge_commit_sha, base: .base.ref} | tojson';
const TYPES = 'feat|fix|docs|test|refactor|perf|style|chore|build|ci|revert';
const day = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'America/Los_Angeles' });

/** One line, such as "**Added:** delete and warn (#31)". */
export function entry({ number, title, url }: PullRequest): string {
  const [, type, rest] = new RegExp(`^(${TYPES})(?:\\(.*?\\))?!?: *(.+)$`, 'i').exec(title) ?? [null, '', title];
  let label = 'Changed';
  let text = rest;
  // The label already says "add" or "fix".
  if (type.toLowerCase() === 'feat') [label, text] = ['Added', rest.replace(/^add /i, '')];
  if (type.toLowerCase() === 'fix') [label, text] = ['Fixed', rest.replace(/^fix /i, '')];
  // Anyone can write a title, so it's shown as plain text. Code stays code.
  const plain = text.replace(/`[^`]+`|[\\*_[\]<]/g, part => (part.length > 1 ? part : `\\${part}`));
  return `- **${label}:** ${plain} ([#${number}](${url}))`;
}

/** The newest day comes first. Each day lists its pull requests in the order they were merged. */
export function writeChangelog(pulls: PullRequest[]): string {
  const sorted = pulls.toSorted((a, b) => a.mergedAt.localeCompare(b.mergedAt) || a.number - b.number);
  const days = Map.groupBy(sorted, pull => day.format(new Date(pull.mergedAt)));
  return [...days].reverse().map(([date, items]) => `### ${date}\n\n${items.map(entry).join('\n')}`).join('\n\n');
}

export function replaceChangelog(readme: string, changelog: string): string {
  const start = readme.indexOf(START);
  const end = readme.lastIndexOf(END);
  if (start < 0 || end < start) throw new Error(`The README needs the markers ${START} and ${END}.`);
  return `${readme.slice(0, start + START.length)}\n${changelog}\n${readme.slice(end)}`;
}

const run = (command: string, ...args: string[]) => execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();

function succeeds(command: string, ...args: string[]): boolean {
  try {
    execFileSync(command, args, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function main() {
  const lines = run('gh', 'api', '--paginate', 'repos/{owner}/{repo}/pulls?state=closed&per_page=100', '--jq', PULLS);
  const merged: PullRequest[] = lines.split('\n').filter(Boolean).map(line => JSON.parse(line));
  // One that was merged into another branch counts once that branch reaches main.
  const inMain = merged.filter(pull => pull.base === 'main' || succeeds('git', 'merge-base', '--is-ancestor', pull.commit, 'HEAD'));

  const before = readFileSync('README.md', 'utf8');
  const after = replaceChangelog(before, writeChangelog(inMain));
  if (after === before) return console.log('The changelog is already up to date.');
  writeFileSync('README.md', after);
  run('git', 'commit', '--quiet', '--message', 'docs: update the changelog', '--', 'README.md');
  if (succeeds('git', 'push', '--quiet', 'origin', 'HEAD:main')) return console.log('Updated the changelog.');

  run('git', 'fetch', '--quiet', 'origin', 'main');
  if (run('git', 'rev-parse', 'FETCH_HEAD') === run('git', 'rev-parse', 'HEAD~')) throw new Error("Couldn't push to main.");
  console.log('Something newer was merged meanwhile. The next run updates the changelog.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
