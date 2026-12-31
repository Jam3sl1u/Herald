import { createHash } from 'node:crypto';

/** Cyrillic and Greek letters that look like Latin ones. */
const LOOK_ALIKES = new Map(Object.entries({
  а: 'a', в: 'b', с: 'c', ԁ: 'd', е: 'e', һ: 'h', і: 'i', ј: 'j', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', ѕ: 's', т: 't', х: 'x', у: 'y',
  α: 'a', β: 'b', ε: 'e', ι: 'i', κ: 'k', ν: 'v', ο: 'o', ρ: 'p', τ: 't', υ: 'u', χ: 'x',
}));
/** Greek capitals that look like a different Latin letter than their small form does. */
const CAPITALS = new Map(Object.entries({ Μ: 'm', Ν: 'n', Η: 'h', Ζ: 'z', Υ: 'y' }));
const latinFor = (letter: string) => CAPITALS.get(letter) ?? LOOK_ALIKES.get(letter.toLowerCase());

// One letter that is Latin or looks it, with its accents, standing between separators.
const small = [...LOOK_ALIKES.keys()].join('');
const LETTER = `[A-Za-z${small}${small.toUpperCase()}${[...CAPITALS.keys()].join('')}]\\p{Mn}*`;
const spelledOut = (separators: string) => new RegExp(`(?<![\\p{L}\\p{N}\\p{Mn}])${LETTER}(?:[${separators}]${LETTER}){3,}(?![\\p{L}\\p{N}])`, 'gu');
const BY_SYMBOLS = spelledOut('._*-');
const BY_ANYTHING = spelledOut(' ._*-');

/** Undoes common ways of hiding words, and says whether the author used one. */
export function cleanText(raw: string): { text: string; disguised: boolean } {
  let disguised = false;
  // Taken apart, so that accents are separate characters until the end.
  let text = raw.normalize('NFKD').replace(/ı/g, 'i');

  // Hidden characters count only between Latin letters. Emoji and some other scripts need them.
  if (/[a-z]\p{Mn}*\p{Cf}[\p{Cf}\p{Mn}]*[a-z]/iu.test(text)) disguised = true;
  text = text.replace(/\p{Cf}/gu, '').replace(/([A-Za-z])\p{Mn}+/gu, '$1');

  const rejoin = (pattern: RegExp) => {
    text = text.replace(pattern, word => {
      if (!/[A-Za-z]/.test(word)) return word;
      disguised = true;
      return word.replace(/[ ._*-]/g, '');
    });
  };
  // Symbols first, so that "f.r.e.e n.i.t.r.o" stays two words. Wide gaps last, so that they can separate words.
  rejoin(BY_SYMBOLS);
  rejoin(BY_ANYTHING);
  text = text.replace(/\s+/g, ' ').trim();
  rejoin(BY_ANYTHING);

  text = text.replace(/[\p{L}\p{N}\p{Mn}]+/gu, word => {
    if (!/[A-Za-z]/.test(word) || ![...word].some(latinFor)) return word;
    disguised = true;
    return [...word.replace(/\p{Mn}/gu, '')].map(letter => latinFor(letter) ?? letter).join('');
  });

  return { text: text.toLowerCase().normalize('NFKC').replace(/\s+/g, ' ').trim(), disguised };
}

/** Identifies the same message posted twice, without keeping its text. `attachments` are "name:size". */
export function fingerprint(raw: string, attachments: string[]): string {
  const words = cleanText(raw).text.replace(/[^\p{L}\p{N}]/gu, '');
  return createHash('sha256').update(JSON.stringify([words, [...attachments].sort()])).digest('hex');
}
