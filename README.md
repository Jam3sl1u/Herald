# Herald

A Discord bot that watches the channels you choose for scams and spam, and alerts staff. It never deletes anything by itself: a person always decides.

- High alerts ping staff in a private channel and go to a Telegram group. If nobody takes one within 10 minutes, everyone on the admin list is pinged.
- Each alert has two choices: **Delete and warn**, or **I'll take care of it**.
- Low-risk messages are listed once a day at 6 pm Pacific.
- Only flagged messages are stored, for 30 days.

The full design is in the [PRD](documentation/prd/Herald_PRD_v1_0.md).

## Set up

**1. Create the bot.** In the [Discord Developer Portal](https://discord.com/developers/applications), create a new application, separate from Chariot's. On its Bot page, copy the token and turn on **Message Content Intent**. On its Installation page, invite it with the scopes `bot` and `applications.commands` and these permissions: View Channels, Send Messages, Embed Links, Read Message History, and Manage Messages. Then, in the staff channel only, also allow it to **Mention @everyone, @here, and All Roles**, which Discord requires for pinging a role.

**2. Install it on the server.** It needs Linux with systemd, git, and Node 22.14 or newer installed for the whole system (not with nvm).

```bash
sudo git clone https://github.com/Jam3sl1u/Herald.git /opt/herald
sudo /opt/herald/deploy/install.sh
sudo nano /etc/herald.env            # add the bot token and server ID
sudo /opt/herald/deploy/install.sh   # starts Herald
```

**3. Choose the settings in Discord.** You need the Manage Server permission.

1. `/herald setup` picks the staff channel, roles, and admin list.
2. `/herald channels` picks the channels to watch. Add Herald to any private ones first.
3. `/herald words` adds harmful words. They are kept in the database, never in this repository.
4. `/herald status` shows anything that still needs fixing.

Herald starts in trial mode: it posts alerts but pings nobody. When the alerts look right, turn it off with `/herald trial`.

**Telegram (optional).** Create a bot with [@BotFather](https://t.me/BotFather), add it to your group, and put its token and the group's chat ID in `/etc/herald.env`. Then run `sudo systemctl restart herald`.

## Look after it

| Task | Command |
|---|---|
| Update | `sudo /opt/herald/deploy/update.sh` |
| See the logs | `journalctl -u herald` |
| Restart | `sudo systemctl restart herald` |

If an update doesn't start, the previous version comes back by itself. Nothing here touches Chariot.

## Develop

```bash
npm ci
cp .env.example .env   # use a test bot and server
npm start
npm test
npm run typecheck
```

The tests use stand-ins for Discord and Telegram, so they need no tokens.

## Changelog

Every merged pull request is added here automatically, under its title.

<!-- changelog:start -->
<!-- changelog:end -->
