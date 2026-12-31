export type AlertState = 'open' | 'claimed' | 'confirm' | 'deleted';

const SAYS: Record<AlertState, string> = {
  open: 'Nobody has taken this yet.',
  claimed: 'You have this one. Herald leaves the post alone.',
  confirm: 'Delete 4 copies and warn @sam?',
  deleted: '4 copies deleted. @sam got one warning by DM.',
};
const BUTTONS: Record<AlertState, [string, AlertState, 'main' | 'plain'][]> = {
  open: [['Delete and warn', 'confirm', 'main'], ["I'll take care of it", 'claimed', 'plain']],
  claimed: [['Delete and warn', 'confirm', 'main'], ['Hand it back', 'open', 'plain']],
  confirm: [['Delete 4 copies', 'deleted', 'main'], ['Cancel', 'open', 'plain']],
  deleted: [['Start over', 'open', 'plain']],
};

/** A working copy of the alert staff get. It fills [data-status] and [data-actions] inside `root`. */
export function alertDesk(root: HTMLElement, onChange: (state: AlertState, before: AlertState) => void = () => {}) {
  const status = root.querySelector<HTMLElement>('[data-status]')!;
  const actions = root.querySelector<HTMLElement>('[data-actions]')!;
  let state: AlertState = 'open';
  let owner = false;

  function show(next: AlertState) {
    const before = state;
    const focused = actions.contains(document.activeElement);
    // Canceling goes back to whoever had the alert before.
    if (before === 'confirm' && next === 'open' && owner) next = 'claimed';
    if (next === 'claimed') owner = true;
    if (next === 'deleted' || (next === 'open' && before !== 'confirm')) owner = false;
    state = next;
    root.dataset.state = state;
    status.textContent = SAYS[state];
    actions.replaceChildren(...BUTTONS[state].map(([label, to, kind]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = kind;
      button.textContent = label;
      button.addEventListener('click', () => show(to));
      return button;
    }));
    if (focused) actions.querySelector('button')?.focus({ preventScroll: true });
    if (before !== state) onChange(state, before);
  }
  status.setAttribute('role', 'status');
  show('open');
}
