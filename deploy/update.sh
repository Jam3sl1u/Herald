#!/usr/bin/env bash
# Updates Herald to the latest version. The new copy is prepared beside the running one. If it doesn't start, the
# old one comes back with the database as it was.
set -euo pipefail
NEXT=/opt/herald.next
PREVIOUS=/opt/herald.previous
SAVED=/var/lib/herald.saved

# Bash reads scripts as it runs them. Being in a function keeps this safe while its own folder is replaced.
main() {
  # shellcheck source=deploy/common.sh
  source "$(dirname "$(readlink -f "$0")")/common.sh"
  require_root
  find_node >/dev/null
  # Held until this script ends.
  exec 9>/run/herald-update.lock
  flock --nonblock 9 || fail "Another update is already running."
  cd "$APP"
  [[ -z $(git status --porcelain) ]] || fail "Files in $APP were changed by hand. Undo that first: git -C $APP status"

  rm -rf "$NEXT"
  cp -a "$APP" "$NEXT"
  cd "$NEXT"
  local old
  old=$(git rev-parse HEAD)
  if ! git pull --quiet --ff-only; then
    rm -rf "$NEXT"
    fail "Couldn't download the new version. Nothing changed, and Herald is still running."
  fi
  if [[ $(git rev-parse HEAD) == "$old" ]]; then
    rm -rf "$NEXT"
    echo "Herald is already up to date."
    return
  fi

  echo "Preparing the new version..."
  if ! { install_packages && npm run --silent typecheck; }; then
    rm -rf "$NEXT"
    fail "The new version didn't pass its checks. Nothing changed, and Herald is still running."
  fi

  # From here on, finish even if the SSH connection drops.
  trap '' HUP INT PIPE
  systemctl stop herald
  # A new version may change the database in a way that the old one can't read.
  rm -rf "$SAVED" "$PREVIOUS"
  cp -a "$DATA" "$SAVED"
  mv "$APP" "$PREVIOUS"
  mv "$NEXT" "$APP"
  cd "$APP"
  install_unit
  if restart_and_check; then
    # The saved database may hold flagged messages, so it isn't kept.
    rm -rf "$SAVED" "$PREVIOUS"
    # Names the last real change, not the automatic changelog commit after it.
    echo "Updated to $(git log -1 --format='%h %s' --invert-grep --grep='^docs: update the changelog$')." || true # The terminal may be gone.
    return
  fi

  echo "Going back to the previous version..." >&2 || true
  cd /
  systemctl stop herald
  rm -rf "$APP" "$DATA"
  mv "$PREVIOUS" "$APP"
  mv "$SAVED" "$DATA"
  install_unit
  restart_and_check || fail "The previous version didn't start either. Check: journalctl -u herald"
  fail "The update was undone. The previous version is running."
}

main "$@"
exit
