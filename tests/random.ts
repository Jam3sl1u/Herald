/** Repeatable random choices for tests. The same seed always gives the same run, so a failure can be replayed. */
export class Random {
  constructor(private state: number) {}
  /** From 0 up to, but not including, 1. */
  next() {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(from: number, to: number) { return from + Math.floor(this.next() * (to - from + 1)); }
  pick<T>(items: readonly T[]): T { return items[this.int(0, items.length - 1)]; }
  chance(probability: number) { return this.next() < probability; }
  /** Text from every corner of Unicode, including broken characters. */
  text(longest = 60) {
    return Array.from({ length: this.int(0, longest) }, () => this.pick([
      () => String.fromCharCode(this.int(32, 126)),
      () => this.pick([' ', '\n', '\t', '\u00a0', '.', '_', '*', '-', '`', '|', '~', '@', '<', '>', '[', ']', '(', ')']),
      () => this.pick(['\u200b', '\u200d', '\u202e', '\u2060', '\ufeff', '\u00ad', '\ufe0f', '\u0301', '\u0000']),
      () => this.pick(['а', 'е', 'о', 'ρ', 'ı', 'İ', 'ß', 'ﬁ', 'Ａ', '𝐟', 'ⓐ', '中', '그', 'の', 'ش', 'א', 'ไ']),
      () => this.pick(['👨‍👩‍👧', '🎉', '❤️', '🇺🇸', '\ud800', '\udc00']),
      () => String.fromCodePoint(this.int(0, 0x10ffff)),
    ])()).join('');
  }
}
/** Runs a check with many seeds, and names the seed when one fails. */
export function manyTimes(count: number, check: (random: Random, seed: number) => void) {
  for (let seed = 1; seed <= count; seed++) {
    try { check(new Random(seed), seed); } catch (error) {
      if (error instanceof Error) error.message = `[seed ${seed}] ${error.message}`;
      throw error;
    }
  }
}
