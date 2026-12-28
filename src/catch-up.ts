import { SnowflakeUtil, type Guild, type GuildTextBasedChannel, type Message } from 'discord.js';
import { log } from './log.js';

const PAGE = 100;

/**
 * Everything posted since a time in the watched channels and their active threads, oldest first.
 * One order across all channels lets repeats be counted as if the messages had arrived live.
 */
export async function messagesSince(guild: Guild, watched: string[], since: number): Promise<Message[]> {
  const threads = await guild.channels.fetchActiveThreads().then(active => [...active.threads.values()], error => {
    log.error('Catching up on threads', error);
    return [];
  });
  const places = new Map<string, GuildTextBasedChannel>();
  for (const id of watched) {
    const channel = guild.channels.cache.get(id);
    if (channel?.isTextBased()) places.set(id, channel);
  }
  for (const thread of threads) if (thread.parentId && watched.includes(thread.parentId)) places.set(thread.id, thread);

  const found: Message[] = [];
  for (const channel of places.values()) {
    try {
      let after = SnowflakeUtil.generate({ timestamp: since }).toString();
      for (;;) {
        const page = [...(await channel.messages.fetch({ after, limit: PAGE })).values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp || (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
        found.push(...page);
        if (page.length < PAGE) break;
        after = page.at(-1)!.id;
      }
    } catch (error) {
      log.error('Catching up on one channel', error);
    }
  }
  return found.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
}
