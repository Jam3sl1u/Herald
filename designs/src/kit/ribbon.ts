import * as THREE from 'three';
import { drawn } from './stage.js';

export type Said = [name: string, text: string];

/** Prints a channel's posts side by side on one long strip. */
export function printFeed(channel: string, posts: Said[], font: string, colors: { paper: string; ink: string; soft: string }, renderer?: THREE.WebGLRenderer) {
  const strip = drawn(4096, 192, ctx => {
    ctx.fillStyle = colors.paper; ctx.fillRect(0, 0, 4096, 192);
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
    ctx.fillStyle = colors.soft; ctx.fillText(channel, x, 100);
    x += label + gap;
    posts.forEach(([name, text], i) => {
      ctx.fillStyle = colors.ink;
      ctx.font = `700 ${size}px ${font}`; ctx.fillText(name, x, 100);
      const first = ctx.measureText(`${name} `).width + 14;
      ctx.font = `400 ${size}px ${font}`; ctx.fillText(text, x + first, 100);
      x += sizes[i] + gap;
    });
  }, renderer);
  strip.wrapS = THREE.RepeatWrapping;
  return strip;
}

export type Course = (s: number, time: number, out: THREE.Vector3) => { twist: number };

/** A long printed band that follows a course through space. */
export function createRibbon(course: Course, width: number, map: THREE.Texture, back: string, paper: string, repeat = 1.6, steps = 260) {
  const position = new THREE.BufferAttribute(new Float32Array((steps + 1) * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const normal = new THREE.BufferAttribute(new Float32Array((steps + 1) * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const uv = new Float32Array((steps + 1) * 4);
  const index: number[] = [];
  for (let i = 0; i <= steps; i++) {
    uv.set([(i / steps) * repeat, 0, (i / steps) * repeat, 1], i * 4);
    if (i < steps) { const a = i * 2; index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const geometry = new THREE.BufferGeometry().setAttribute('position', position).setAttribute('normal', normal).setAttribute('uv', new THREE.BufferAttribute(uv, 2)).setIndex(index);
  const fade = { value: 0 };
  const front = new THREE.MeshStandardMaterial({ map, roughness: .85 });
  // Lets the printing fade until the band is blank.
  front.onBeforeCompile = shader => {
    shader.uniforms.uFade = fade;
    shader.uniforms.uPaper = { value: new THREE.Color(paper) };
    shader.fragmentShader = `uniform float uFade; uniform vec3 uPaper;\n${shader.fragmentShader}`.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb = mix(diffuseColor.rgb, uPaper, uFade);');
  };
  const root = new THREE.Group();
  root.add(new THREE.Mesh(geometry, front), new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: back, roughness: .7, side: THREE.BackSide })));
  root.children.forEach(mesh => { mesh.frustumCulled = false; });

  const at = new THREE.Vector3(), ahead = new THREE.Vector3(), along = new THREE.Vector3(), up = new THREE.Vector3(), out = new THREE.Vector3();
  /** The middle of the band at `s`, with the directions along it and out of it. */
  function frame(s: number, time: number) {
    const { twist } = course(s, time, at);
    course(s + .004, time, ahead);
    along.copy(ahead).sub(at).normalize();
    up.set(0, 1, 0).addScaledVector(along, -along.y).normalize().applyAxisAngle(along, twist);
    out.crossVectors(along, up);
    return { at, along, up, out };
  }
  function update(time: number) {
    for (let i = 0; i <= steps; i++) {
      frame(i / steps, time);
      position.setXYZ(i * 2, at.x - up.x * width / 2, at.y - up.y * width / 2, at.z - up.z * width / 2);
      position.setXYZ(i * 2 + 1, at.x + up.x * width / 2, at.y + up.y * width / 2, at.z + up.z * width / 2);
      normal.setXYZ(i * 2, out.x, out.y, out.z);
      normal.setXYZ(i * 2 + 1, out.x, out.y, out.z);
    }
    position.needsUpdate = normal.needsUpdate = true;
  }
  return { root, update, frame, map, fade };
}
