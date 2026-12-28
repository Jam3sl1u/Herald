# shellcheck shell=bash disable=SC2034
# Shared by install.sh and update.sh. Everything here belongs to Herald. Nothing touches Chariot.
umask 022
APP=/opt/herald
UNIT=/etc/systemd/system/herald.service
DATA=/var/lib/herald

fail() { echo "Error: $*" >&2; exit 1; }

require_root() { [[ $EUID -eq 0 ]] || fail "Run this with sudo."; }

# Prints the real path of a Node that the service can use.
find_node() {
  local node
  node=$(readlink -f "$(command -v node || true)") || true
  [[ -x $node ]] || fail "Node isn't installed. Install Node 22.14 or newer for the whole system."
  # The service can't see home folders, which is where nvm puts Node.
  case $node in /home/* | /root/*) fail "Node is in a home folder ($node). Install it for the whole system instead." ;; esac
  "$node" -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 14) ? 0 : 1)' ||
    fail "Node $("$node" --version) is too old. Herald needs 22.14 or newer."
  echo "$node"
}

# Installs packages in the current folder. No package may run its own install script, since this runs as root.
install_packages() { npm ci --ignore-scripts --no-audit --no-fund --loglevel=error; }

install_unit() {
  local node
  node=$(find_node)
  sed "s|@NODE@|$node|" "$APP/deploy/herald.service" >"$UNIT"
  systemctl daemon-reload
}

# Restarts Herald and waits up to a minute for it to report ready.
restart_and_check() {
  systemctl restart herald
  local run
  run=$(systemctl show --property=InvocationID --value herald)
  for _ in {1..30}; do
    sleep 2
    if [[ $(journalctl --quiet "_SYSTEMD_INVOCATION_ID=$run") == *"Herald is ready"* ]]; then
      echo "Herald is ready."
      return 0
    fi
    # A different run means that this one stopped.
    [[ $(systemctl show --property=InvocationID --value herald) == "$run" ]] || break
    systemctl is-active --quiet herald || break
  done
  echo "Herald did not start. Its last messages:" >&2
  journalctl --quiet --unit=herald --lines=10 --output=cat >&2
  return 1
}
