export type Line = 'indented' | 'embattled' | 'wavy';

/** The traditional ways of drawing the line that divides a shield, from -1 to 1. */
const LINES: Record<Line, (at: number) => number> = {
  indented: at => Math.abs(((at % 1) + 1) % 1 - .5) * 4 - 1,
  embattled: at => (((at % 1) + 1) % 1 < .5 ? 1 : -1),
  wavy: at => Math.sin(at * Math.PI * 2),
};

/**
 * Divides a field in two and swaps the colors across the line, which heralds call counterchanging.
 * It works by laying a copy of the field's face over the first one and cutting it along the line.
 */
export function counterchange(field: HTMLElement, line: Line, way: 'pale' | 'fess') {
  const face = field.querySelector<HTMLElement>('.face')!;
  const copy = face.cloneNode(true) as HTMLElement;
  copy.classList.add('swapped');
  copy.setAttribute('aria-hidden', 'true');
  copy.inert = true;
  for (const part of copy.querySelectorAll('[id]')) part.removeAttribute('id');
  face.after(copy);
  let width = 0, height = 0, last = .5;
  const measure = () => { width = face.offsetWidth; height = face.offsetHeight; cut(last); };

  /** Moves the line. 0 is the left or top edge, 1 the right or bottom. */
  function cut(at: number) {
    last = at;
    const long = way === 'pale' ? height : width;
    const across = way === 'pale' ? width : height;
    const tooth = Math.max(36, Math.min(width, 1600) / 22);
    const deep = tooth * (line === 'embattled' ? .34 : .42);
    const steps = line === 'wavy' ? 10 : line === 'embattled' ? 2 : 2;
    const points: string[] = [];
    const add = (along: number, side: number) => points.push(way === 'pale' ? `${side.toFixed(1)}px ${along.toFixed(1)}px` : `${along.toFixed(1)}px ${side.toFixed(1)}px`);
    for (let i = 0; i <= Math.ceil(long / tooth) * steps; i++) {
      const along = (i / steps) * tooth;
      if (line === 'embattled') add(along, at * across - LINES.embattled((i - .5) / steps) * deep);
      add(along, at * across - LINES[line](i / steps + (line === 'embattled' ? .01 : 0)) * deep);
    }
    if (way === 'pale') copy.style.clipPath = `polygon(${points.join(',')}, 0 ${long + tooth}px, 0 0)`;
    else copy.style.clipPath = `polygon(${points.join(',')}, ${long + tooth}px ${across + 200}px, 0 ${across + 200}px)`;
  }
  new ResizeObserver(measure).observe(face);
  measure();
  return { cut, measure };
}
