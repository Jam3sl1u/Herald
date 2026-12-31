import type { RuleName } from '../rules/rules.js';
import type { Level } from '../rules/score.js';

/** Each rule's sign, drawn in a 100 by 100 box. `cut` shapes are filled with holes, `line` shapes are thick strokes. */
type Sign = { name: string; many?: string; cut?: string; line?: string; width?: number };
const ring = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z`;

export const SIGNS: Record<RuleName, Sign> = {
  repeat_many: { name: 'four lozenges', cut: 'M50 2L67 26L50 50L33 26ZM50 50L67 74L50 98L33 74ZM16 26L33 50L16 74L-1 50ZM84 26L101 50L84 74L67 50Z' },
  repeat_two: { name: 'two lozenges', cut: 'M28 14L50 50L28 86L6 50ZM72 14L94 50L72 86L50 50Z' },
  pricey_giveaway: { name: 'a crown', cut: `M8 74L4 26L28 46L50 12L72 46L96 26L92 74ZM9 80H91V92H9Z${ring(50, 60, 6)}` },
  money_bait: { name: 'a hook', cut: 'M8 60L22 34L34 60Z', line: `M62 26V62A20.500 20.500 0 0 1 21 62V54${ring(62, 14, 7)}`, width: 10 },
  unknown_link: { name: 'a chain', line: 'M44 32H26A18 18 0 0 0 26 68H44M56 32H74A18 18 0 0 1 74 68H56M32 50H68', width: 12 },
  new_member_image: { name: 'a label', cut: 'M4 30H96V46H88L92 74H72L76 46H58L62 74H38L42 46H24L28 74H8L12 46H4Z' },
  mass_ping: { name: 'a horn', cut: 'M4 40H20V60H4ZM24 40L58 36Q78 30 94 8V92Q78 70 58 64L24 60ZM30 66H44V88H30Z' },
  disguised: { name: 'a mask', cut: 'M4 30Q28 18 50 32Q72 18 96 30Q100 62 78 72Q60 76 50 58Q40 76 22 72Q0 62 4 30ZM18 46Q28 36 40 48Q28 58 18 46ZM82 46Q72 36 60 48Q72 58 82 46Z' },
  giveaway: { name: 'a hand', cut: 'M24 52H76V74Q76 96 50 96Q24 96 24 74Z', line: 'M30 60V28M43.500 56V16M57 56V16M70 60V24M80 74L90 52', width: 11 },
  selling: { name: 'a tag', cut: `M50 4L82 32V96H18V32Z${ring(50, 32, 8)}` },
  off_platform: { name: 'a swallow', cut: 'M2 34Q30 28 48 50Q66 18 98 10Q88 44 64 60L74 92L51 72L26 90L38 60Q18 54 2 34Z' },
  asks_dm: { name: 'a letter', cut: 'M4 20H96L50 58ZM4 32L36 58L4 80ZM96 32L64 58L96 80ZM42 63L50 70L58 63L92 88H8Z' },
  pressure: { name: 'an hourglass', cut: 'M18 4H82V15H75Q73 38 57 50Q73 62 75 85H82V96H18V85H25Q27 62 43 50Q27 38 25 15H18Z' },
  fake_site: { name: 'a serpent', cut: `M58 10Q82 4 92 22L74 32Q62 32 56 26Z`, line: 'M64 21Q30 14 29 34Q28 50 50 52Q74 54 72 70Q68 90 14 84', width: 13 },
  link_mismatch: { name: 'a broken chain', line: 'M40 26H26A18 18 0 0 0 26 62H34M60 74H74A18 18 0 0 0 74 38H66M46 40L38 14M54 60L62 86', width: 11 },
  harmful_word: { name: 'a flame', cut: 'M52 2Q50 26 70 42Q90 62 74 84Q62 98 50 98Q64 84 50 64Q34 82 46 98Q26 96 20 78Q12 58 34 38Q48 24 52 2Z' },
};

export const signSvg = (rule: RuleName) => {
  const { cut, line, width } = SIGNS[rule];
  return `<svg viewBox="-2 0 104 100" aria-hidden="true">${cut ? `<path d="${cut}" fill="currentColor" fill-rule="evenodd"/>` : ''}${line ? `<path d="${line}" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linejoin="round"/>` : ''}</svg>`;
};

function sign(ctx: CanvasRenderingContext2D, rule: RuleName, x: number, y: number, size: number, color: string) {
  const { cut, line, width = 10 } = SIGNS[rule];
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(size / 100, size / 100);
  ctx.fillStyle = ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  if (cut) ctx.fill(new Path2D(cut), 'evenodd');
  if (line) ctx.stroke(new Path2D(line));
  ctx.restore();
}

export type Tinctures = { field: string; second: string; charge: string };
export type Bearing = { level: Level | 'none'; reasons: { rule: RuleName }[]; text: string };

const hash = (text: string) => [...text].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)!) >>> 0, 11);
const FIELDS = ['pale', 'bend', 'chevron', 'quarterly', 'fess', 'saltire'] as const;
/** How a post's shield is divided. The same post always gets the same one. */
export const fieldOf = (text: string) => FIELDS[hash(text) % FIELDS.length];
const FIELD_NAMES: Record<(typeof FIELDS)[number], string> = { pale: 'split down the middle', bend: 'split corner to corner', chevron: 'split by a chevron', quarterly: 'split in quarters', fess: 'split across the middle', saltire: 'split by a cross' };

/** Where the signs sit, from the top. Heralds call the most common one "two and one". */
const ROWS: Record<number, number[]> = { 1: [1], 2: [1, 1], 3: [2, 1], 4: [2, 2], 5: [2, 1, 2], 6: [2, 2, 2], 7: [2, 3, 2], 8: [3, 2, 3] };

/** Draws the arms of one post, filling the whole box. */
export function drawArms(ctx: CanvasRenderingContext2D, w: number, h: number, { level, reasons, text }: Bearing, { field, second, charge }: Tinctures) {
  ctx.fillStyle = field;
  ctx.fillRect(0, 0, w, h);
  if (level === 'none') return;
  ctx.fillStyle = second;
  const shape = (...points: [number, number][]) => { ctx.beginPath(); points.forEach(([x, y]) => ctx.lineTo(x * w, y * h)); ctx.fill(); };
  switch (fieldOf(text)) {
    case 'pale': shape([.5, 0], [1, 0], [1, 1], [.5, 1]); break;
    case 'bend': shape([0, 0], [1, 1], [0, 1]); break;
    case 'chevron': shape([0, 1], [0, .82], [.5, .36], [1, .82], [1, 1]); break;
    case 'quarterly': shape([.5, 0], [1, 0], [1, .5], [.5, .5]); shape([0, .5], [.5, .5], [.5, 1], [0, 1]); break;
    case 'fess': shape([0, .5], [1, .5], [1, 1], [0, 1]); break;
    case 'saltire': shape([0, 0], [.5, .5], [0, 1]); shape([1, 0], [.5, .5], [1, 1]); break;
  }
  const rules = reasons.slice(0, 8).map(reason => reason.rule);
  const rows = ROWS[rules.length] ?? [];
  const size = Math.min(w / (Math.max(...rows, 1) * 1.28), h * .8 / (rows.length * 1.18), w * .56);
  let next = 0;
  rows.forEach((count, row) => {
    const y = h * .46 + (row - (rows.length - 1) / 2) * size * 1.24;
    for (let i = 0; i < count; i++) sign(ctx, rules[next++], w / 2 + (i - (count - 1) / 2) * size * 1.3, y, size, charge);
  });
}

/** Describes the arms in one plain sentence. */
export function blazon({ level, reasons, text }: Bearing, colors: Record<Level | 'none', string>) {
  if (level === 'none') return 'A plain white banner, with nothing to report.';
  const names = reasons.map(reason => SIGNS[reason.rule].name);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')}${names.length > 2 ? ',' : ''} and ${names.at(-1)}` : names[0];
  return `${colors[level]}, ${FIELD_NAMES[fieldOf(text)]}, with ${list}.`;
}
