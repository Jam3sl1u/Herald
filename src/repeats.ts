export const REPEAT_WINDOW_MS = 10 * 60_000;
const SWEEP_EVERY_MS = 60_000;

/** Where and when one copy was posted, and when it was deleted, if it was. `at` is the message's own time, not when Herald saw it. */
export type Copy = { messageId: string; channelId: string; at: number; removedAt?: number | null };
export type Repeats = { channels: number; copiesInChannel: number; copies: Copy[] };

/** Remembers who posted what in the last 10 minutes. Holds fingerprints and IDs, never message text. */
export class RepeatTracker {
  private readonly copies = new Map<string, Copy[]>();
  private readonly keys = new Map<string, string>();
  private sweptAt = 0;

  /** Messages currently remembered. */
  get size() { return this.keys.size; }

  /** Adds a message and returns every copy by the same person within 10 minutes, itself included, oldest first. */
  record(authorId: string, fingerprint: string, copy: Copy): Repeats {
    this.forget(copy.messageId);
    this.sweep(copy.at);
    const key = `${authorId}:${fingerprint}`;
    const all = [...(this.copies.get(key) ?? []), copy].sort((a, b) => a.at - b.at);
    this.copies.set(key, all);
    this.keys.set(copy.messageId, key);
    const recent = all.filter(other => Math.abs(other.at - copy.at) <= REPEAT_WINDOW_MS);
    return {
      channels: new Set(recent.map(other => other.channelId)).size,
      copiesInChannel: recent.filter(other => other.channelId === copy.channelId).length,
      copies: recent,
    };
  }

  /** Notes that a message was deleted. It still counts as a repeat. */
  removed(messageId: string, at: number) {
    const copy = this.copies.get(this.keys.get(messageId) ?? '')?.find(copy => copy.messageId === messageId);
    if (copy) copy.removedAt = at;
  }
  /** Remembered messages in a channel. */
  messagesIn(channelId: string) { return [...this.copies.values()].flat().filter(copy => copy.channelId === channelId).map(copy => copy.messageId); }

  private forget(messageId: string) {
    const key = this.keys.get(messageId);
    if (!key) return;
    this.keys.delete(messageId);
    const rest = this.copies.get(key)!.filter(copy => copy.messageId !== messageId);
    if (rest.length) this.copies.set(key, rest);
    else this.copies.delete(key);
  }

  /** Drops messages that can no longer match one posted at `now`. */
  private sweep(now: number) {
    if (now - this.sweptAt < SWEEP_EVERY_MS) return;
    this.sweptAt = now;
    for (const copy of [...this.copies.values()].flat()) if (now - copy.at > REPEAT_WINDOW_MS) this.forget(copy.messageId);
  }
}
