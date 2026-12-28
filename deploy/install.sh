#!/usr/bin/env bash
# Installs Herald on a Linux server with systemd. Safe to run again: it keeps your settings and database.
#   sudo git clone https://github.com/Jam3sl1u/Herald.git /opt/herald && sudo /opt/herald/deploy/install.sh
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."
# shellcheck source=deploy/common.sh
source deploy/common.sh
ENV_FILE=/etc/herald.env

require_root
[[ $PWD == "$APP" ]] || fail "Herald must be in $APP. Run: git clone https://github.com/Jam3sl1u/Herald.git $APP"
command -v systemctl >/dev/null || fail "This server doesn't use systemd."
find_node >/dev/null

echo "Installing packages..."
install_packages
chmod -R go+rX "$APP"

if ! id herald &>/dev/null; then
  useradd --system --home-dir "$DATA" --no-create-home --shell /usr/sbin/nologin herald
fi

if [[ ! -e $ENV_FILE ]]; then
  (umask 077 && sed 's|^HERALD_DB_PATH=.*|HERALD_DB_PATH='"$DATA"'/herald.db|' .env.example >"$ENV_FILE")
fi

install_unit
systemctl enable --quiet herald

if grep -Eq '^DISCORD_BOT_TOKEN=.+' "$ENV_FILE" && grep -Eq '^DISCORD_GUILD_ID=.+' "$ENV_FILE"; then
  restart_and_check
else
  echo "Installed. Next, add your bot token and server ID, then start Herald:"
  echo "  sudo nano $ENV_FILE"
  echo "  sudo $APP/deploy/install.sh"
fi
