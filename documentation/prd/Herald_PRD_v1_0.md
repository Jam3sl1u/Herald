# Herald PRD

Version 1.0 · 2026-12-28 · Owner: James Liu

Herald is a Discord bot that watches chosen channels for scams and spam, alerts staff, and leaves every decision to a person. It runs next to Chariot on the same VPS, as its own process with its own bot account.

Choices James made are listed in section 2. Everything else is a proposed default that he can change.

## 1. Goals

| Goal | How we know it works |
|---|---|
| The media team no longer has to watch channels | After the trial week, staff rely on alerts instead of checking channels |
| Risky messages surface quickly | An alert appears within 5 seconds of a post while Herald is connected |
| Alerts are worth reading | By the end of the trial, staff agree that at least 3 in 4 medium and high alerts were worth seeing |
| One person handles each alert | No alert has two owners, and no member gets two warnings for one alert |

**Not in this version:** AI message reading, WhatsApp, SMS, a web dashboard, support for more than one Discord server, reading text inside images, and detecting self-harm, grooming, or subtle harassment. Fixed rules do that last group badly, so don't tell staff that Herald covers it.

## 2. Decisions made

| Topic | Decision |
|---|---|
| Bot | Separate from Chariot, same Discord server, same VPS |
| Detection | Fixed rules, no AI: harmful words, selling, giveaways, time in the server |
| Channels | Admins choose any number |
| Alerts | Private staff channel on Discord first, Telegram second |
| Handling | Each alert has two choices: **Delete and warn**, or **I'll take care of it**, which makes that person the owner |
| Repeats | One alert that says how many copies there are and where |
| Deletion | Herald deletes only when a person clicks **Delete and warn**, then sends the member a warning DM |
| Low risk | Daily summary at 6 pm Pacific, skipped when empty |
| Overnight | High alerts ping on both Discord and Telegram at any hour |
| Backup | Unclaimed high alerts ping the admin list after 10 minutes, and any admin can take them. The list is specific people, picked from the server's members. |
| Privacy | Only flagged messages are stored, for 30 days |

## 3. How it works

```mermaid
flowchart LR
  msg["Message posted or edited"] --> score["Score it"]
  score -->|under 25| drop["Nothing saved"]
  score -->|low| sum["Daily summary"]
  score -->|medium| staff["Staff channel, ping media"]
  score -->|high| both["Staff channel and Telegram, ping staff and media"]
  both -->|unclaimed 10 min| admin["Ping admins"]
  staff --> claim["Someone picks an option"]
  both --> claim
  admin --> claim
  claim --> out["They handle it themselves, or click Delete and warn"]
```

| Level | Points | What happens |
|---|---|---|
| Low | 25 to 44 | Listed in the daily summary. No ping. |
| Medium | 45 to 74 | Staff channel alert. Pings the media role. |
| High | 75 or more, or an automatic rule | Staff channel alert and Telegram. Pings the staff and media roles. |

A staff channel alert looks like this:

```
🔴 HIGH (94) · Likely scam
@sam · in the server 1 yr 11 mo · 0 earlier alerts in 30 days
"Giving away my MacBook for free, dm me"

Why: pricey item for free +40 · same message in 3+ channels +45 · asks for a DM +15
     (contact points reduced: long-time member)
⚠ Posted 4 times: #rides, #drivers, #general, #events

[Delete and warn] [I'll take care of it]    Open message ↗
```

**Delete and warn** has Herald remove every copy and DM the member. **I'll take care of it** tells the team that this person owns it, and Herald does nothing more to the message. There is no separate button for false alarms or for marking an alert done.

## 4. Requirements

### Watching

| ID | Requirement |
|---|---|
| HER-001 | Score every new message in a watched channel and in public threads under it. Ignore bots, webhooks, and the staff channel. |
| HER-002 | Score edited messages again when the content changed. An alert's level can go up but never down, and it keeps the text that was flagged. |
| HER-003 | Score the content of forwarded messages too. |
| HER-004 | After downtime, check messages posted since Herald was last connected, going back at most 24 hours. The same message never produces a second alert. |

### Alerts

| ID | Requirement |
|---|---|
| HER-010 | Post medium and high alerts with the member, time in the server, text, reasons, copies, and buttons shown above. |
| HER-011 | Show flagged text in a code block, so links in it can't be clicked by accident. |
| HER-012 | If the same person posts the same message within 10 minutes, update the open alert instead of posting another. Show the copy count and a link to every copy. |
| HER-013 | If copies or an edit raise the level, ping once more for the new level. |
| HER-014 | At 6 pm Pacific, post a summary of low items: channel, reasons, and link, without text or names. On Mondays, add how many alerts each rule produced, and how many ended in **Delete and warn**. A rule with many alerts and few deletions may be too sensitive. |

### Handling

| ID | Requirement |
|---|---|
| HER-020 | Only people with a staff or media role, or on the admin list, can act. Check this on every click. |
| HER-021 | **I'll take care of it** claims the alert and shows who has it. If two people click together, one wins and the other sees who has it. |
| HER-022 | After a claim, that button becomes **Hand it back**, which leaves the alert without an owner again. An admin can take over someone else's claim. |
| HER-023 | **Delete and warn** stays available after a claim, but only to the claimer or an admin. Nobody has to claim an alert before using it. |
| HER-024 | **Delete and warn** asks for confirmation, deletes every listed copy, then sends one DM. |
| HER-025 | If some copies can't be deleted, list them with links. Send the DM if at least one was deleted. |
| HER-026 | If the DM can't be delivered, say so on the alert. |
| HER-027 | Staff can right-click any message (long-press on a phone), choose Apps, then **Delete and warn**. This records an alert marked "Flagged by staff". It uses the same confirmation as the button, with an extra warning if the author is staff, media, or an admin. |
| HER-028 | If a flagged message disappears another way, mark the alert and offer **Send warning**. Never send it automatically, because the member may have deleted their own message. |

### Telegram and backup

| ID | Requirement |
|---|---|
| HER-030 | Send high alerts to one Telegram group with level, channel, reasons, and a link. Leave out the message text and member name. |
| HER-031 | If Telegram fails, try 3 times over 3 minutes, then say so on the Discord alert. Herald works normally with no Telegram set up. |
| HER-032 | If a high alert is unclaimed after 10 minutes, ping everyone on the admin list on Discord and send a second Telegram message. Do this once per alert. If someone hands the alert back after the 10-minute mark and admins haven't been pinged yet, ping them then. |

### Admin commands

These need the Manage Server permission, as in Chariot. Being on the admin list doesn't grant it, so people on the list can handle alerts but can't change settings or the list itself.

| Command | Purpose |
|---|---|
| `/herald channels` | Add or remove watched channels with a picker (25 at a time, no overall limit) |
| `/herald setup` | Set the staff channel, pick roles for staff, media, and trusted, and pick the people on the admin list. Can be changed at any time. |
| `/herald words` | Add, remove, or list harmful words, safe phrases, and known-good sites |
| `/herald points` | View or change a rule's points |
| `/herald trial` | Turn trial mode on or off |
| `/herald status` | Show watched channels, roles, trial mode, missing permissions, and Telegram health |

**HER-040:** Trial mode is on at first launch. Alerts post normally, but there are no pings, Telegram messages, or backup reminders. It stays on until an admin turns it off.

## 5. Scoring

`score()` is a pure function: message details in, level and reasons out. It has no Discord or database access, which keeps it easy to test.

### Steps

1. **Clean the text.** Apply Unicode NFKC, remove hidden characters, convert Cyrillic and Greek look-alikes inside Latin words, and rejoin spaced-out words of 4 or more letters. Note whether a disguise was found.
2. **Apply automatic rules** (below).
3. **Remove safe phrases** such as "free dinner", "free ride", "are you free", "feel free", and "free tonight".
4. **Add points.** Each rule counts once.
5. **Adjust for time in the server.**
6. **Pick the higher** of the points level and the automatic level.

```
score = round((core + (everyday + supporting) × longTime) × newness)

longTime = 0.6 if in the server 180+ days, else 1
newness  = 1.6 under 1 day · 1.4 under 7 days · 1.2 under 30 days · else 1
           plus 0.2 if the Discord account is under 30 days old
```

If the join date is unknown, for example because the member left, use 1 for both, plus the account-age addition.

### Automatic rules

| Rule | Level | Detail |
|---|---|---|
| `fake_site` | High | The address imitates Discord, Nitro, or Steam and isn't on the official or known-good list. Undo swaps such as `0`→`o`, `1`→`l`, and `cl`→`d`, then look for the name or a near-miss. |
| `link_mismatch` | High | A link's visible text shows one site but goes to another |
| `harmful_word` | Set per word | Whole-word match. Chinese, Japanese, and Korean terms match anywhere, because those words aren't always separated by spaces. |

### Point rules

| Group | Rule | Signal | Points |
|---|---|---|---|
| Core | `repeat_many` | Same message in 3+ channels, or 3+ times in one channel, within 10 minutes | 45 |
| Core | `pricey_giveaway` | Expensive item for free (MacBook, PS5, tickets, Nitro, gift card) | 40 |
| Core | `money_bait` | Crypto, investing, "$500/week", loans, gift cards | 30 |
| Core | `unknown_link` | Link not on the known-good list, a shortened link, or an invite to another server | 25 |
| Core | `new_member_image` | Image with no text from someone who joined under 7 days ago | 25 |
| Core | `repeat_two` | Same message in 2 channels within 10 minutes | 20 |
| Core | `mass_ping` | Tries to ping everyone, or pings 5+ people | 20 |
| Core | `disguised` | Disguise found in step 1 | 20 |
| Everyday | `giveaway` | Giving something away | 25 |
| Everyday | `selling` | Selling something | 20 |
| Supporting | `off_platform` | Moves people to WhatsApp, Telegram, text, or email | 25 |
| Supporting | `asks_dm` | Asks for a DM. Not added on top of `off_platform`. | 15 |
| Supporting | `pressure` | "First 10 people", "only today" | 10 |

- Supporting rules count only alongside a core or everyday rule. Otherwise every "need a ride, text me" would be flagged.
- Repeat rules skip messages under 15 characters with no link or attachment, so saying "lol" three times is fine.
- `pricey_giveaway` replaces `giveaway` rather than adding to it.
- Trusted roles skip the repeat and mass-ping rules, so leaders can post announcements. Every other rule still applies, because leader accounts can be hijacked too.
- Long-time members get no discount on core rules, for the same reason.

### Expected results

These are the starting test cases. "Days" is time in the server.

| Message | Days | Result |
|---|---|---|
| "Free MacBook, DM me your number" | 2 | High |
| "Giving away my MacBook for free, dm me" | 700 | Medium |
| The same, in 4 channels | 700 | High |
| "Earn $500/week from home, WhatsApp me" | 400 | Medium |
| "free nitro https://dlscord-gift.com/x" | 900 | High |
| "f r e e MacBook dm me" | 60 | High |
| "Selling 2 concert tickets $80 each, text 949-555-0100" | 3 | Medium |
| The same | 400 | Low |
| Image with no text, in 4 channels | 2 | High |
| Announcement with a tinyurl link in 4 channels, from a trusted role | 800 | Low |
| "Selling my old desk, dm me" | 400 | Not flagged |
| "Need a ride from Middle Earth, text me at 949-555-0100" | 1 | Not flagged |
| "Free dinner at fellowship tonight!" | 1 | Not flagged |
| "Free iPhone charger in the lost and found" | 400 | Low (known false alarm) |

A throwaway version of these rules gave these results across 44 sample messages. The samples were made up, so expect to tune points during the trial.

## 6. Technical design

### Stack

TypeScript on Node 22.14+ (the oldest version `better-sqlite3` 13 runs on) with `discord.js` 14, `better-sqlite3`, and `luxon`. Run with `tsx` and test with Node's built-in runner. Telegram needs only `fetch`.

### Files

| File | Job |
|---|---|
| `src/index.ts` | Start and stop |
| `src/config.ts` | Read and check environment variables |
| `src/bot.ts` | Discord connection, message events, catch-up |
| `src/score.ts` | Cleaning, rules, and points (pure) |
| `src/rules.ts` | Starting patterns, points, safe phrases, and sites |
| `src/repeats.ts` | 10-minute in-memory repeat tracker |
| `src/alerts.ts` | Build alerts and handle buttons, deletion, and DMs |
| `src/commands.ts` | `/herald` commands and the right-click action |
| `src/store.ts` | Database reads and writes |
| `src/telegram.ts` | Send Telegram messages |
| `src/jobs.ts` | One-minute timer: backup pings, Telegram retries, summary, cleanup |

### Discord settings

- **Intents:** `Guilds`, `GuildMessages`, and `MessageContent`. Message Content must be turned on in the Discord developer portal. The member list intent isn't needed, because each new message includes the author's join date.
- **Permissions in watched channels:** View Channel, Read Message History, and Manage Messages. Private channels must be shared with Herald.
- **Permissions in the staff channel:** View Channel, Send Messages, Embed Links, Read Message History, and Mention Everyone. Discord requires that last one to ping a role that isn't open to mentions. Grant it only in this channel, and allow only the configured roles and admin-list members in each message's `allowedMentions`. Everyone on the admin list needs access to this channel, or the ping won't reach them. `/herald status` flags anyone who lacks it.
- **Message cache:** set to 0, with message partials on, so Herald doesn't keep chat in memory.

### Database

One SQLite file, using WAL mode, `foreign_keys = ON`, and `secure_delete = ON`.

```sql
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);            -- JSON values
CREATE TABLE watched_channels (channel_id TEXT PRIMARY KEY);
CREATE TABLE terms (
  kind  TEXT NOT NULL CHECK (kind IN ('harmful','safe_phrase','good_site')),
  value TEXT NOT NULL,
  level TEXT CHECK (level IN ('low','medium','high')),
  PRIMARY KEY (kind, value),
  CHECK ((kind = 'harmful') = (level IS NOT NULL))
);
CREATE TABLE alerts (
  id               INTEGER PRIMARY KEY,
  author_id        TEXT NOT NULL,
  author_name      TEXT,                      -- NULL once expired
  content          TEXT,                      -- NULL once expired
  joined_at        INTEGER,                   -- when the member joined, if known
  fingerprint      TEXT NOT NULL,             -- SHA-256 of the cleaned message
  level            TEXT NOT NULL CHECK (level IN ('low','medium','high')),
  score            INTEGER NOT NULL,
  reasons          TEXT NOT NULL,             -- JSON [{rule, points}] or [{rule, level}]
  edited           INTEGER NOT NULL DEFAULT 0,
  flagged_by       TEXT,                      -- set when staff flagged it by hand
  status           TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','claimed','deleted')),
  claimed_by       TEXT,
  deleted_by       TEXT,
  deleted_at       INTEGER,
  warning          TEXT CHECK (warning IN ('pending','sent','failed','unconfirmed')),
  staff_channel_id TEXT,                      -- NULL for low alerts, which have no post
  staff_message_id TEXT,
  dirty            INTEGER NOT NULL DEFAULT 1, -- the staff post needs creating or updating
  pinged_level     TEXT,                      -- highest level staff were told about
  telegram         TEXT CHECK (telegram IN ('pending','sent','failed')),
  telegram_tries   INTEGER NOT NULL DEFAULT 0,
  telegram_next_at INTEGER,
  high_since       INTEGER,                   -- when it became high; starts the 10 minutes
  escalated_at     INTEGER,                   -- when nobody had taken it in time
  backup_pinged_at INTEGER,                   -- when the ping about that got through
  created_at       INTEGER NOT NULL,          -- Unix ms
  last_copy_at     INTEGER NOT NULL,
  CHECK ((status = 'deleted') = (deleted_by IS NOT NULL)),
  CHECK (status <> 'claimed' OR claimed_by IS NOT NULL)
);
CREATE INDEX alerts_by_author ON alerts (author_id, fingerprint, last_copy_at);
CREATE INDEX alerts_by_status ON alerts (status, level, created_at);
CREATE TABLE alert_messages (
  message_id TEXT PRIMARY KEY,
  alert_id   INTEGER NOT NULL REFERENCES alerts(id) ON DELETE CASCADE,
  channel_id TEXT NOT NULL,
  posted_at  INTEGER NOT NULL,
  removed_at INTEGER
);
CREATE INDEX messages_by_alert ON alert_messages (alert_id);
```

`settings` holds the staff channel, roles, admin list (user IDs), points, trial mode, last summary date, and `last_seen_at`. There is one row per setting, and each value is JSON.

### Behavior that needs care

**One message at a time.** Messages go through a single in-process queue, so two copies arriving together can't create two alerts.

**Repeats.** The tracker maps `(author, fingerprint)` to message ID, channel, and message time for the last 10 minutes. The fingerprint is a SHA-256 of the cleaned text without spaces, punctuation, or emoji, plus attachment names and sizes. It holds no message text. Use the message's own timestamp, so catch-up gives the same result as live messages.

**Claims and deletions.** Each is one conditional update. If it changes no rows, someone else got there first:

```sql
UPDATE alerts SET status = 'claimed', claimed_by = ? WHERE id = ? AND status = 'open';
UPDATE alerts SET status = 'deleted', deleted_by = ?, deleted_at = ?, warning = 'pending'
 WHERE id = ? AND status <> 'deleted';
```

**Delete and warn.**

1. Acknowledge the click right away. Discord allows 3 seconds.
2. After confirmation, mark the alert deleted with the update above.
3. Delete each copy one by one. "Unknown message" (10008) counts as already gone.
4. Send the DM. Code 50007 or 50278 means the member can't be reached, so save `failed`.
5. Update the alert.

If Herald stops partway, any `pending` warning becomes `unconfirmed` at the next start and is not resent. Staff see that on the alert. A missed warning is better than a double one.

**Who deleted a message.** Discord's delete event has only message, channel, and server IDs. Its audit log merges deletions, so it can't reliably fill the gap. That is why HER-027 and HER-028 exist.

**Catch-up.** While connected, save `last_seen_at` every minute. On each new Discord session, fetch messages in watched channels and their active threads from 2 minutes before that time. `alert_messages.message_id` is unique, so overlap is harmless. Edits to older messages made while Herald was offline are missed.

**30-day cleanup.** Once a day, for alerts older than 30 days: clear the text and name, edit the staff message to "Alert expired", then delete the row. If the edit fails for any reason except a missing message or channel, keep the emptied row and try again the next day.

**Telegram.** POST to `sendMessage`. The bot token is part of the URL, so never log the URL or raw error. On a 429, wait for `retry_after`.

**Staff channel unavailable.** Log the setup problem, send high alerts to Telegram, and post the alerts when the channel works again.

### Warning DM

> Hi, a staff member in **{server}** removed your message in **#{channel}** because it looked like a scam or spam. Please don't post it again.
>
> If you didn't write it, someone may have access to your account. Change your password and turn on two-factor login.
>
> If you think this was a mistake, please message a staff member in the server. Replies here aren't read.

For harmful-word alerts, the reason is "because it broke our language guidelines" and the second paragraph is left out. If copies were in several channels, name them all. For a message that staff picked by hand and Herald wouldn't have flagged, the reason is "because it broke the server's rules", also without the second paragraph.

### Security and privacy

- Unflagged messages are never saved.
- Logs contain alert numbers, rule names, and error codes. They never contain message text, names, Discord IDs, or tokens.
- Provider snapshots of the VPS may keep flagged messages past 30 days. Keep snapshots for 30 days or less, or exclude Herald's data folder.
- Add a line to the server rules saying Herald checks public channels.

## 7. Running on the VPS

Herald only makes outgoing connections, so it needs no open port, domain, or web server. It shares no files, tokens, or database with Chariot. Run exactly one copy.

| Setting | Required | Notes |
|---|---|---|
| `DISCORD_BOT_TOKEN` | Yes | Herald's own token, not Chariot's |
| `DISCORD_GUILD_ID` | Yes | The shared server |
| `HERALD_DB_PATH` | Yes | `/var/lib/herald/herald.db` |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | No | Set both or neither |

On the VPS, keep these in `/etc/herald.env`, owned by root with mode 600. Never commit them. GitHub Actions only runs the type check and tests, so it needs no tokens. If deployment is ever automated through Actions, store the values it needs as GitHub Actions secrets.

```ini
# /etc/systemd/system/herald.service
[Unit]
Description=Herald Discord safety bot
After=network-online.target
Wants=network-online.target

[Service]
User=herald
WorkingDirectory=/opt/herald
EnvironmentFile=/etc/herald.env
ExecStart=/usr/bin/node --import tsx src/index.ts
Restart=always
RestartSec=5
StateDirectory=herald
MemoryMax=512M
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

Set the `ExecStart` path to wherever `which node` points. Node must be installed system-wide, because `ProtectHome` blocks a copy installed with nvm in a home folder. The memory cap keeps a Herald fault from starving Chariot.

**First install**

1. Create a new Discord application and bot, turn on Message Content, and invite it with the permissions above.
2. Create the `herald` system user, clone the repo to `/opt/herald`, and run `npm ci`.
3. Add the environment file and service file, then run `sudo systemctl enable --now herald`.
4. In Discord, run `/herald setup`, then `/herald channels`, then `/herald status`.

**Updating:** `git pull && npm ci && sudo systemctl restart herald`

**Logs:** `journalctl -u herald`

## 8. Build plan

| Step | Includes | Done when |
|---|---|---|
| 1. Scoring | `score.ts`, `rules.ts`, `repeats.ts` | Every expected result in section 5 passes as a test |
| 2. Alerts | Database, message events, commands, alerts, claiming, catch-up | A test post in a watched channel can be claimed and handed back, and 4 copies make one alert |
| 3. Delete and warn | Button, right-click action, DM, missing-message handling | All copies go, one DM arrives, and a member with DMs off shows as not delivered |
| 4. Telegram and timers | Telegram, backup ping, summary, cleanup | An unclaimed high alert pings admins once, including after a restart |
| 5. Launch | VPS install and trial week | Points are tuned and an admin turns trial mode off |

**Automated tests** use in-memory SQLite and stand-ins for Discord and Telegram. They must cover scoring, two people claiming at once, repeats, a restart partway through a deletion, and cleanup.

**Manual check** happens in a private test channel on the real server, with a second Discord account.

## 9. Needed before launch

None of these hold up building.

- The harmful word list, with a level for each. Start with direct threats (high), slurs (medium), and explicit sexual terms (medium).
- Which Discord roles count as staff, media, and trusted, and which people go on the admin list.
- The private staff channel, and a Telegram group with its bot.

## 10. Known limits

- Herald can't see private DMs between members or read text inside images.
- Starting rules are in English. Admins can add harmful words and safe phrases in any language.
- New scam wording is missed until someone adds a rule. Changing the selling, giveaway, or money patterns means editing `rules.ts`.
- Someone who leaves and rejoins counts as new.
- Different people posting the same scam create separate alerts.
