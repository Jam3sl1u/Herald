# Herald design

Status: approved by James on 2026-12-28, and replaced by the [Herald PRD](../../../documentation/prd/Herald_PRD_v1_0.md). Where they differ, follow the PRD. Notably, Herald runs on the same VPS as Chariot, not on Render, anyone on the admin list is the backup for unclaimed high alerts, and alerts have two choices instead of four buttons.

Items marked **(my call)** were filled in by Claude and not decided by James. The open decisions are at the end.

## Why

The media team has to keep watching many Discord channels for scams and spam. Herald watches instead, tells the right people, and leaves every decision to a person.

**Goals**

- Surface scam and spam messages in chosen channels within seconds.
- Give staff enough in one alert to decide without searching.
- Make sure exactly one person is handling each alert.
- Tell a member when staff remove their message.

**Non-goals for the first version**

- AI reading of messages, WhatsApp, SMS, a web dashboard.
- Reading text inside images.
- Detecting self-harm, grooming, or subtle harassment. Fixed rules do this badly, and Herald should not be described as covering it.

**What would make this a failure**

- So many false alarms that staff mute the channel.
- Herald removing a message or warning a member without a person choosing it.
- Trusted members getting a free pass, because hijacked accounts of trusted members are a main way scams spread.

## Decided by James

- Separate bot from Chariot, in the same Discord server.
- Any number of channels, chosen by admins.
- Alerts go to a private staff channel on Discord. Telegram is the second step.
- People claim alerts.
- Repeats of a message become one alert, and the alert says so.
- Only flagged messages are stored, for 30 days.
- A member gets a warning DM when their message is deleted.
- The main worry is scams and spam.
- Detection uses fixed rules: harmful words, selling, free giveaways, and time in the server.

## Approaches considered

| Approach | Trade-off | Outcome |
|---|---|---|
| Separate bot with fixed rules | Predictable, explainable, and messages stay within Discord and Herald. Misses new wording until someone adds it. | **Picked by James** |
| Same bot, with AI judging messages | Understands wording better. Sends member messages to an outside service and costs money per message. | Not now |
| Add it to Chariot | One thing to run. A fault in either stops both, and Chariot would need permission to read chat. | Rejected |
| Only Discord's built-in AutoMod | Free and available today. Matches keywords and can post to an alert channel, but has no time-in-server scoring, claiming, Telegram, or warning DMs. | Useful stopgap, not a replacement |

## How an alert works

1. Someone posts or edits a message in a watched channel, or in a thread under one.
2. Herald scores it. Below 25 points, nothing happens and nothing is stored.
3. Herald acts on the level:

| Level | Points | Action |
|---|---|---|
| Low | 25 to 44 | Listed in a daily summary in the staff channel. No ping. |
| Medium | 45 to 74 | Alert in the staff channel. Pings media. |
| High | 75 or more, or an automatic high rule | Alert in the staff channel. Pings staff and media. Also sent to Telegram. |

4. A person claims it, then picks an outcome: delete and warn, false alarm, or resolved with no action.
5. If a high alert is unclaimed after 10 minutes, Herald pings the backup person once on Discord and Telegram.

```
🔴 HIGH (94) · Likely scam
@sam · in the server 1 yr 11 mo · 0 earlier alerts in 30 days
"Giving away my MacBook for free, dm me"

Why: pricey item for free +40 · posted in 4 channels +45 · asks for a DM +15
     (contact points reduced: long-time member)
⚠ Same message posted 4 times: #rides, #drivers, #general, #events

[Open message] [I'll handle it] [Delete and warn] [False alarm] [Resolved]
```

After a claim, the alert shows who has it. The claimer can release it, and an admin can reassign it by claiming over them. **(my call)**

### Repeats

- The same person posting the same message within 10 minutes updates one alert. Capitals, spacing, emoji, and punctuation are ignored. Images match on file name and size.
- The alert lists every channel and the number of copies, with a link to each.
- If copies push the level up, Herald pings once more for the new level. **(my call)**
- To count copies, Herald holds recent messages in memory for 10 minutes and never saves them.
- Different people posting the same thing get separate alerts. **(my call)**

### Delete and warn

Discord tells bots that a message was deleted, but not who deleted it. Its audit log merges several deletions into one entry, so it cannot be relied on to match a person to a message. Herald therefore needs to be the thing that deletes, at a person's click:

- **Delete and warn** on the alert asks for confirmation ("Delete 4 copies and warn @sam?"), deletes every listed copy, and sends one DM.
- For a message Herald missed, staff can right-click it (long-press on a phone), then choose Apps, then **Delete and warn**.
- If a flagged message disappears any other way, the alert says so and offers **Send warning**. Herald does not send one by itself, because the member may have deleted their own message.
- If the member blocks DMs or has left, the alert says the warning could not be delivered.
- Two people clicking at once produces one deletion and one DM.

Default DM, editable by admins:

> Hi, a staff member in **{server}** removed your message in **#{channel}** because it looked like a scam or spam. Please don't post it again.
>
> If you didn't write it, someone may have access to your account. Change your password and turn on two-factor login.
>
> If you think this was a mistake, please message a staff member in the server. Replies here aren't read.

A second version replaces the first sentence's reason with "because it broke our language guidelines", for harmful-word alerts. The DM contains no links and does not repeat the message. **(my call)**

## Scoring

Every rule is visible in the alert, so staff can see why something was flagged.

### Before scoring

Herald undoes common disguises: look-alike letters, hidden characters, and s p a c e d - o u t words. It then sets aside everyday phrases such as "free dinner", "free ride", "are you free", "feel free", and "free tonight". Admins can add to that list.

### Automatic levels

| Rule | Level |
|---|---|
| Link to a site imitating Discord, Nitro, or Steam | High |
| Link whose visible address differs from where it goes | High |
| Harmful word or phrase on the admins' list | The level chosen for that word |

Harmful words match whole words, so harmless words that contain them are not flagged. The starting list has three groups: direct threats (high), slurs (medium), and explicit sexual terms (medium). James approves the actual list before launch.

### Points

Each rule counts once per message.

| Group | Signal | Points |
|---|---|---|
| Core | Expensive item for free (MacBook, PS5, tickets, Nitro, gift card) | 40 |
| Core | Money bait (crypto, investing, "$500/week", loans, gift cards) | 30 |
| Core | Unknown or shortened link, or an invite to another server | 25 |
| Core | Same message in 3 or more channels, or 3 or more times in one channel, within 10 minutes | 45 |
| Core | Same message in 2 channels within 10 minutes | 20 |
| Core | Tries to ping everyone, or pings 5 or more people | 20 |
| Core | Disguised wording | 20 |
| Core | Image with no text from someone who joined in the last 7 days | 25 |
| Everyday | Giving something away | 25 |
| Everyday | Selling something | 20 |
| Supporting | Moves people to WhatsApp, Telegram, text, or email | 25 |
| Supporting | Asks for a DM | 15 |
| Supporting | Pressure ("first 10 people", "only today") | 10 |

If both contact signals appear, only the larger counts. Supporting signals count only when a core or everyday signal is present. Otherwise "need a ride, text me at..." would be flagged every week.

### Time in the server

| Time in the server | Effect |
|---|---|
| Under 1 day | Total × 1.6 |
| 1 to 6 days | Total × 1.4 |
| 7 to 29 days | Total × 1.2 |
| 30 to 179 days | No change |
| 180 days or more | Everyday and supporting points × 0.6. Core points stay in full. |

A Discord account less than 30 days old adds 0.2 to the multiplier. Being new never flags anyone by itself, because the multiplier applies only to points already scored. Someone who leaves and rejoins counts as new.

Admins can mark leader roles as trusted. Trusted roles can post announcements across channels and ping everyone without scoring for it. Every other rule still applies to them.

### Check of the numbers

I ran the main point rules against 30 made-up messages in a throwaway script. The first pass had 3 mismatches. I raised one value (expensive item for free, 35 to 40) and changed two expected results that I judged to be wrong or acceptable. This shows the numbers are consistent, not that they are accurate on real messages. The disguise, mass-ping, link-mismatch, and harmful-word rules were not in that check.

| Message | Member for | Result |
|---|---|---|
| "Free MacBook, DM me your number" | 2 days | High |
| "Giving away my MacBook for free, dm me" | 2 years | Medium |
| The same, in 4 channels | 2 years | High |
| "Selling 2 concert tickets $80 each, text 949-555-0100" | 3 days | Medium |
| The same | 1 year | Low |
| "Selling my old desk, dm me" | 1 year | Not flagged |
| "Need a ride from Middle Earth, text me at 949-555-0100" | 1 day | Not flagged |
| "Free dinner at fellowship tonight!" | 1 day | Not flagged |
| "Free iPhone charger in the lost and found" | 1 year | Low (a known false alarm) |

### Getting better over time

- **Trial week:** for the first week, alerts post without pings, Telegram, or the backup reminder, so points can be adjusted. **(my call)**
- **False alarm** stops alerts for the same person posting the same message again for 30 days.
- The Monday summary shows how many alerts and false alarms each rule produced. Herald never changes its own rules.

## Setup and permissions

Admins (Manage Server, as in Chariot) manage everything with Discord commands **(my call)**:

- `/herald channels`: pick channels to watch, up to 25 at a time, with no overall limit. New channels are not watched until someone adds them.
- `/herald alerts`: set the staff channel, staff role, media role, backup person, and summary time.
- `/herald words`: add or remove harmful words, safe phrases, and known-good sites.
- `/herald points`: view or change point values.
- `/herald trusted`: mark leader roles as trusted.
- `/herald status`: show what is being watched and whether Telegram works.

Only the staff and media roles can use alert buttons and the right-click action. Herald checks this on every click.

Herald needs Discord's Message Content setting turned on, and permission to view, send, and manage messages in watched channels. Private channels must be shared with it. It ignores bots, including Chariot, and does not scan the staff channel.

## Telegram

One private group for staff and media **(my call)**. A Telegram alert gives the level, channel, reason, and a link to the Discord alert. It leaves out the message text and the member's name, so member content stays in Discord and Herald. Claiming happens in Discord.

## Privacy

- Unflagged messages are never saved.
- After 30 days, Herald deletes its record and removes the message text and member name from the alert in the staff channel.
- Logs never contain message text, names, or Discord IDs.
- Members should be told, for example in the server rules, that Herald checks public channels.

## How it is built (my calls)

- TypeScript, Node, and discord.js, matching Chariot.
- One always-on process on Render, where Chariot's code suggests it already runs. Not confirmed.
- A small SQLite database on a Render disk. Chariot's Google Sheet approach does not suit this, because a Sheet's version history can keep deleted messages past 30 days.
- Scoring is a pure function with no Discord access, tested against a growing list of real examples with names removed.

**When things go wrong**

- Telegram fails: retry three times, then say so on the Discord alert.
- Herald restarts: claims, alerts, and backup timers survive. Messages posted while it was down are checked on return, going back at most 24 hours.
- The staff channel is missing: send high alerts to Telegram and log a setup error.

## Build order

1. Watching channels, scoring, alerts, claiming, and repeats.
2. Delete and warn.
3. Telegram, backup reminder, and daily summary.
4. Trial week, then turn on pings.

## Known limits

- Private DMs between members are invisible to Herald.
- Text inside images is not read.
- New scam wording is missed until a rule is added.
- Hosting has a small ongoing cost. Render lists disks at $0.25 per GB per month, plus the always-on process.

## Open decisions

| # | Decision | Recommendation |
|---|---|---|
| 1 | May Herald delete a message when a person clicks the button? | Yes. It is the only dependable way to know staff deleted it. |
| 2 | Should low-risk items be summarized daily or weekly? | Daily at 6 pm Pacific, skipped when empty. |
| 3 | Should high alerts reach Telegram overnight? | Yes. High should be rare, and people can mute the group. |
| 4 | Who is the backup for unclaimed high alerts? | James to name. Does not block building. |

## Sources

- [Discord gateway events](https://github.com/discord/discord-api-docs/blob/main/developers/events/gateway-events.mdx) and [audit log](https://github.com/discord/discord-api-docs/blob/main/developers/resources/audit-log.mdx)
- [Discord auto moderation](https://github.com/discord/discord-api-docs/blob/main/developers/resources/auto-moderation.mdx)
- [Render pricing](https://render.com/pricing)
- [Kaspersky on Discord scams](https://www.kaspersky.com/resource-center/threats/discord-scams)
