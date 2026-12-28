import { createHash } from 'node:crypto';

/** Cyrillic and Greek letters that look like Latin ones. */
const LOOK_ALIKES = new Map(Object.entries({
  а: 'a', в: 'b', с: 'c', ԁ: 'd', е: 'e', һ: 'h', і: 'i', ј: 'j', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', ѕ: 's', т: 't', х: 'x', у: 'y',
  α: 'a', β: 'b', ε: 'e', ι: 'i', κ: 'k', ν: 'v', ο: 'o', ρ: 'p', τ: 't', υ: 'u', χ: 'x',
}));

/** Undoes common ways of hiding words, and says whether the author used one. */
export function cleanText(raw: string): { text: string; disguised: boolean } {
  let disguised = false;
  let text = raw.normalize('NFKD').replace(/([A-Za-z])\p{Mn}+/gu, '$1').normalize('NFKC');

  // Hidden characters count only between Latin letters. Emoji and some other scripts need them.
  if (/[a-z]\p{Cf}+[a-z]/iu.test(text)) disguised = true;
  text = text.replace(/\p{Cf}/gu, '').toLowerCase().replace(/ı/g, 'i');

  text = text.replace(/[\p{L}\p{N}]+/gu, word => {
    if (!/[a-z]/.test(word) || !/[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(word)) return word;
    disguised = true;
    return [...word].map(letter => LOOK_ALIKES.get(letter) ?? letter).join('');
  });

  // Symbols first, so that "f.r.e.e n.i.t.r.o" stays two words.
  for (const spaced of [/(?<![\p{L}\p{N}])[a-z](?:[._*-][a-z]){3,}(?![\p{L}\p{N}])/gu, /(?<![\p{L}\p{N}])[a-z](?:[ ._*-][a-z]){3,}(?![\p{L}\p{N}])/gu]) {
    text = text.replace(spaced, word => {
      disguised = true;
      return word.replace(/[ ._*-]/g, '');
    });
  }

  return { text: text.replace(/\s+/g, ' ').trim(), disguised };
}

/** Identifies the same message posted twice, without keeping its text. `attachments` are "name:size". */
export function fingerprint(raw: string, attachments: string[]): string {
  const words = cleanText(raw).text.replace(/[^\p{L}\p{N}]/gu, '');
  return createHash('sha256').update(JSON.stringify([words, [...attachments].sort()])).digest('hex');
}
