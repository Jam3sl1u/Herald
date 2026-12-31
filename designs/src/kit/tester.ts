import { check, POSTS, type Post, type Result } from './check.js';

const DAYS: [number, string][] = [[0, 'today'], [3, '3 days ago'], [60, '2 months ago'], [700, '2 years ago']];

/** Lets a visitor write a post and see what Herald's rules make of it. Fills [data-tester] with its controls. */
export function tester(root: HTMLElement, onResult: (result: Result, post: Post, typed: boolean) => void, first = 0) {
  const box = root.querySelector<HTMLElement>('[data-tester]')!;
  const id = 'post';
  box.innerHTML = `
    <div class="field text"><label for="${id}-text">Post</label><textarea id="${id}-text" rows="2" maxlength="400" spellcheck="false"></textarea></div>
    <div class="field"><label for="${id}-days">Joined the server</label><select id="${id}-days">${DAYS.map(([value, name]) => `<option value="${value}">${name}</option>`).join('')}</select></div>
    <div class="field"><label for="${id}-channels">Posted in</label><select id="${id}-channels">${[1, 2, 3, 4].map(n => `<option value="${n}">${n} channel${n > 1 ? 's' : ''}</option>`).join('')}</select></div>
    <div class="samples" role="group" aria-label="Sample posts">${POSTS.map((post, i) => `<button type="button" data-post="${i}">${post.name}</button>`).join('')}</div>`;
  const text = box.querySelector('textarea')!;
  const [days, channels] = box.querySelectorAll('select');
  const samples = [...box.querySelectorAll<HTMLButtonElement>('[data-post]')];

  function update(typed: boolean) {
    const post = { text: text.value, days: Number(days.value), channels: Number(channels.value) };
    samples.forEach((sample, i) => sample.setAttribute('aria-pressed', String(POSTS[i].text === post.text)));
    onResult(check(post), post, typed);
  }
  function load(post: Post) {
    text.value = post.text;
    days.value = String(DAYS.reduce((best, [value]) => (Math.abs(value - post.days) < Math.abs(best - post.days) ? value : best), 0));
    channels.value = String(post.channels);
    update(false);
  }
  samples.forEach((sample, i) => sample.addEventListener('click', () => load(POSTS[i])));
  box.addEventListener('input', () => update(true));
  load(POSTS[first]);
  return { load };
}
