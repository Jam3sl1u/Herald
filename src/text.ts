/** Joins lines into pages that each fit in one Discord message. */
export function pages(lines: string[], limit = 1900): string[] {
  const result: string[] = [];
  let page: string | null = null;
  for (let line of lines) {
    while (line.length > limit) {
      if (page !== null) result.push(page);
      page = null;
      result.push(line.slice(0, limit));
      line = line.slice(limit);
    }
    if (page !== null && page.length + 1 + line.length > limit) {
      result.push(page);
      page = null;
    }
    page = page === null ? line : `${page}\n${line}`;
  }
  if (page !== null) result.push(page);
  return result;
}

/** "a, b and c" */
export const listOf = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
export const plural = (count: number, word: string, many = `${word}s`) => `${count} ${count === 1 ? word : many}`;
