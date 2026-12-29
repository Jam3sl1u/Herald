#!/usr/bin/env bash
# Installs, crashes and updates Herald on a real Linux machine with systemd, against a stand-in Discord.
# Changes /opt, /etc and system services, so it only runs on a throwaway GitHub Actions machine.
set -euo pipefail
[[ ${CI:-} == true && $EUID -eq 0 ]] || { echo "Only for CI, as root." >&2; exit 1; }
cd "$(dirname "$0")/.."
work=$(mktemp -d)
chmod 755 "$work"

step() { echo "== $*"; }
check() { local what=$1; shift; if "$@"; then echo "   ok: $what"; else echo "   FAILED: $what" >&2; journalctl -u herald -n 30 --no-pager -o cat >&2; exit 1; fi; }
same() { [[ $1 == "$2" ]] || { echo "   expected '$2', got '$1'" >&2; return 1; }; }
different() { [[ $1 != "$2" ]]; }
fails() { ! "$@"; }
pid() { systemctl show --property=MainPID --value "${1:-herald}"; }
ready_count() { journalctl -u herald -o cat | grep -c "Herald is ready" || true; }
# Herald waits 90 seconds before it comes back.
wait_ready() { for _ in {1..120}; do [[ $(ready_count) -gt $1 ]] && return 0; sleep 1; done; return 1; }
# Runs a command that must fail and say this.
refuses() {
  local why=$1
  shift
  if "$@" >"$work/output" 2>&1 || ! grep -q "$why" "$work/output"; then cat "$work/output" >&2; return 1; fi
}
# Updates while nobody reads the output any more, like a connection that drops.
update_unread() { { env --default-signal=PIPE /opt/herald/deploy/update.sh 2>&1 || true; } | head -n 1 >/dev/null; }
release() { git -C "$work/dev" commit --quiet --all --message "$1" && git -C "$work/dev" push --quiet origin HEAD:main; }

step "A stand-in for Chariot, which must never be touched"
systemd-run --quiet --unit=chariot sleep infinity
chariot=$(pid chariot)

step "Set up a repository to install from"
git config --global --add safe.directory '*'
git config --global commit.gpgsign false
git config --global user.name Test
git config --global user.email test@example.com
git init --quiet --bare --initial-branch=main "$work/origin.git"
git push --quiet "$work/origin.git" HEAD:refs/heads/main
git clone --quiet "$work/origin.git" "$work/dev"
git clone --quiet "$work/origin.git" /opt/herald

step "Installs that can't work"
git clone --quiet "$work/origin.git" "$work/elsewhere"
check "in the wrong folder" refuses "must be in /opt/herald" "$work/elsewhere/deploy/install.sh"
check "without sudo" refuses "with sudo" setpriv --reuid=65534 --regid=65534 --clear-groups /opt/herald/deploy/install.sh
mkdir -p /root/nvm
cp "$(readlink -f "$(command -v node)")" /root/nvm/node
check "with Node in a home folder" refuses "home folder" env PATH="/root/nvm:$PATH" /opt/herald/deploy/install.sh
rm -r /root/nvm
check "change nothing" same "$(ls -d /etc/herald.env /etc/systemd/system/herald.service /opt/herald/node_modules 2>/dev/null)" ""

step "First install"
/opt/herald/deploy/install.sh
check "settings are private" same "$(stat -c '%U %a' /etc/herald.env)" "root 600"
check "the herald user can't sign in" same "$(getent passwd herald | cut -d: -f7)" /usr/sbin/nologin
check "starts after a reboot" systemctl is-enabled --quiet herald
check "waits for its settings before starting" fails systemctl is-active --quiet herald
check "the service file is valid" systemd-analyze verify /etc/systemd/system/herald.service

step "Install again with settings"
node --import tsx tests/serve-fake.ts >"$work/address" &
trap 'kill %1' EXIT
for _ in {1..20}; do [[ -s $work/address ]] && break; sleep 0.5; done
sed -i "s|^DISCORD_BOT_TOKEN=.*|DISCORD_BOT_TOKEN=very-secret|; s|^DISCORD_GUILD_ID=.*|DISCORD_GUILD_ID=800000000000000001|" /etc/herald.env
mkdir -p /etc/systemd/system/herald.service.d
printf '[Service]\nExecStart=\nExecStart=%s --import tsx tests/run-fake.ts %s\n' "$(readlink -f "$(command -v node)")" "$(cat "$work/address")" >/etc/systemd/system/herald.service.d/fake.conf
settings=$(sha256sum /etc/herald.env)
/opt/herald/deploy/install.sh
check "is running" systemctl is-active --quiet herald
check "settings are unchanged" same "$(sha256sum /etc/herald.env)" "$settings"
check "the database is private" same "$(stat -c '%U %a' /var/lib/herald /var/lib/herald/herald.db | tr '\n' ' ')" "herald 700 herald 600 "
database=$(stat -c %i /var/lib/herald/herald.db)
/opt/herald/deploy/install.sh
check "a third install keeps the database" same "$(stat -c %i /var/lib/herald/herald.db)" "$database"

step "Crash"
before=$(pid) count=$(ready_count)
kill -9 "$before"
check "comes back by itself" wait_ready "$count"
check "as a new process" different "$(pid)" "$before"

step "Update with nothing new"
before=$(pid)
/opt/herald/deploy/update.sh
check "didn't restart" same "$(pid)" "$before"

step "A good update"
echo "A harmless change." >>"$work/dev/README.md"
release "A good update"
echo "An automatic entry." >>"$work/dev/README.md"
release "docs: update the changelog"
/opt/herald/deploy/update.sh | tee "$work/output"
check "installed the new version" same "$(git -C /opt/herald rev-parse HEAD)" "$(git -C "$work/dev" rev-parse HEAD)"
check "names the change, not the changelog commit after it" grep "^Updated to .* A good update\.$" "$work/output"
check "restarted" different "$(pid)" "$before"
check "is running" systemctl is-active --quiet herald

step "A good update whose connection drops"
echo "Another harmless change." >>"$work/dev/README.md"
release "Another good update"
update_unread
check "installed the new version" same "$(git -C /opt/herald log -1 --format=%s)" "Another good update"
check "is running" systemctl is-active --quiet herald
check "leaves no copy of the database behind" same "$(echo /opt/herald* /var/lib/herald*)" "/opt/herald /var/lib/herald"

step "Updates that can't start"
before=$(pid)
flock /run/herald-update.lock sleep 30 &
other=$!
sleep 1
check "while another one runs" refuses "already running" /opt/herald/deploy/update.sh
pkill -P "$other" sleep
wait "$other" || true
git -C /opt/herald remote set-url origin /nowhere
check "without a connection" refuses "Couldn't download" /opt/herald/deploy/update.sh
git -C /opt/herald remote set-url origin "$work/origin.git"
good=$(git -C "$work/dev" rev-parse HEAD)
git -C "$work/dev" commit --quiet --amend --message "Rewritten"
git -C "$work/dev" push --quiet --force origin HEAD:main
check "after the history was rewritten" refuses "Couldn't download" /opt/herald/deploy/update.sh
git -C "$work/dev" reset --quiet --hard "$good"
git -C "$work/dev" push --quiet --force origin HEAD:main
check "leave nothing behind" same "$(ls -d /opt/herald*)" /opt/herald
check "didn't touch the running copy" same "$(pid) $(git -C /opt/herald log -1 --format=%s)" "$before Another good update"

step "An update that fails the type check"
before=$(pid)
echo "const broken: number = 'text';" >>"$work/dev/src/text.ts"
release "Fails the type check"
check "is refused" fails /opt/herald/deploy/update.sh
check "didn't touch the running copy" same "$(pid) $(git -C /opt/herald log -1 --format=%s)" "$before Another good update"

step "An update that passes the checks but can't start"
sed -i '$d' "$work/dev/src/text.ts"
sed -i "s/log.info('Herald is ready.');/throw new Error('cannot start');/" "$work/dev/src/bot.ts"
# It also changes the database, which the previous version then refuses to open.
# shellcheck disable=SC2016
sed -i 's/^`\];$/`, `ALTER TABLE alerts ADD COLUMN extra INTEGER;`];/' "$work/dev/src/schema.ts"
check "the test changed both files" same "$(git -C "$work/dev" diff --name-only | sort | tr '\n' ' ')" "src/bot.ts src/schema.ts src/text.ts "
release "Cannot start"
check "is refused" fails /opt/herald/deploy/update.sh 2>"$work/output"
check "says it was undone" grep "The previous version is running" "$work/output"
check "leaves no copy of the database behind" same "$(ls -d /var/lib/herald*)" /var/lib/herald
check "went back to the last good version" same "$(git -C /opt/herald log -1 --format=%s)" "Another good update"
check "which is running" systemctl is-active --quiet herald
update_unread
check "goes back even when the connection drops" same "$(git -C /opt/herald log -1 --format=%s)" "Another good update"
check "to a version that runs" systemctl is-active --quiet herald

step "Changes made by hand"
echo "# by hand" >>/opt/herald/README.md
check "stop an update" fails /opt/herald/deploy/update.sh

step "Afterwards"
check "Chariot never restarted" same "$(pid chariot)" "$chariot"
check "the token is not in the logs" fails grep -q very-secret <(journalctl -u herald)
echo "All good."
