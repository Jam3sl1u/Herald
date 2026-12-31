import * as THREE from 'three';
import { drawn } from './stage.js';

export type Said = [name: string, text: string];

/** Prints a channel's posts side by side on one long strip, in black on white. The paper adds the color. */
export function printFeed(channel: string, posts: Said[], font: string, renderer: THREE.WebGLRenderer) {
  const strip = drawn(4096, 192, ctx => {
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 4096, 192);
    ctx.textBaseline = 'middle';
    const measure = (size: number) => posts.map(([name, text]) => {
      ctx.font = `700 ${size}px ${font}`;
      const first = ctx.measureText(`${name} `).width;
      ctx.font = `400 ${size}px ${font}`;
      return first + 14 + ctx.measureText(text).width;
    });
    // Small enough that every post fits on the strip with room around it.
    let size = 78;
    while (measure(size).reduce((a, b) => a + b, 0) > 3050) size -= 2;
    const sizes = measure(size);
    ctx.font = `700 ${size}px ${font}`;
    const label = ctx.measureText(channel).width;
    // Spread the posts so that the strip repeats without a seam.
    const gap = Math.max(60, (4096 - label - sizes.reduce((a, b) => a + b, 0)) / (posts.length + 1));
    let x = gap / 2;
    ctx.fillStyle = '#7c7c7c'; ctx.fillText(channel, x, 100);
    x += label + gap;
    posts.forEach(([name, text], i) => {
      ctx.fillStyle = '#000';
      ctx.font = `700 ${size}px ${font}`; ctx.fillText(name, x, 100);
      const first = ctx.measureText(`${name} `).width + 14;
      ctx.font = `400 ${size}px ${font}`; ctx.fillText(text, x + first, 100);
      x += sizes[i] + gap;
    });
  }, renderer);
  strip.wrapS = THREE.RepeatWrapping;
  return strip;
}
