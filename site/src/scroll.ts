import * as THREE from 'three';
import { clamp, mix } from './motion.js';
import { paper, TONES, type Tones } from './paper.js';

/** How long a scroll is when it is all the way out. Its width is about 1. */
const LONG = 30;
const STEPS = 300;
/** How far a printed strip reaches before it repeats. */
const PRINT = 24;
/** A scroll is narrow in the hand that holds it. */
const broad = (u: number) => mix(.4, 1, THREE.MathUtils.smoothstep(u, .3, 4.5));
const rise = (x: number) => 1 / (1 + Math.exp(-x));

type Fold = { at: number; run: number };
export type Point = { at: THREE.Vector3; up: THREE.Vector3; out: THREE.Vector3 };

/**
 * A long paper scroll, like the ones that angels carry in old paintings. It streams to the right from x = 0,
 * and folds back on itself in places, so that its other side shows. `lane` spreads several of them like a fan.
 */
export function createScroll(map: THREE.Texture, lane: number, folds: Fold[], ink: { value: number }) {
  const rows = 3, count = (STEPS + 1) * rows;
  const attribute = (size: number) => new THREE.BufferAttribute(new Float32Array(count * size), size).setUsage(THREE.DynamicDrawUsage);
  const position = attribute(3), normal = attribute(3), uv = attribute(2), index: number[] = [];
  for (let i = 0; i < STEPS; i++) for (let j = 0; j < rows - 1; j++) { const a = i * rows + j; index.push(a, a + rows, a + 1, a + 1, a + rows, a + rows + 1); }
  const geometry = new THREE.BufferGeometry().setAttribute('position', position).setAttribute('normal', normal).setAttribute('uv', uv).setIndex(index);
  const mesh = new THREE.Mesh(geometry, paper(TONES.pale, { flat: false, back: TONES.yellow, map, ink }));
  // A shadow from one scroll would make the next one hard to read.
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  const spine = new Float32Array((STEPS + 1) * 3);
  let reach = 1;
  const before = new THREE.Vector3(), after = new THREE.Vector3();
  const read = (i: number, to: THREE.Vector3) => to.fromArray(spine, Math.min(STEPS, Math.max(0, i)) * 3);
  /** Fills `to` with the place that is `u` along the scroll. */
  function point(u: number, to: Point) {
    const step = clamp(u / (LONG * reach)) * STEPS, i = Math.floor(step);
    read(i, to.at).lerp(read(i + 1, after), step - i);
    read(i + 1, after).sub(read(i - 1, before)).normalize();
    to.up.set(0, 1, 0).addScaledVector(after, -after.y).normalize();
    to.out.crossVectors(after, to.up);
    return to;
  }
  const spot: Point = { at: new THREE.Vector3(), up: new THREE.Vector3(), out: new THREE.Vector3() };

  /** `out` is how much of the scroll has unrolled, from 0 to 1, and `flow` moves the printing along it. */
  function update(time: number, out: number, flow: number) {
    reach = Math.max(.002, out);
    mesh.visible = out > .01;
    if (!mesh.visible) return;
    const step = (LONG * reach) / STEPS;
    let x = 0, y = 0, z = 0;
    for (let i = 0; i <= STEPS; i++) {
      const u = i * step;
      const fan = lane * (.16 + 1.06 * THREE.MathUtils.smoothstep(u, .5, 6.5));
      spine.set([x, y + fan, z - Math.abs(lane) * .25], i * 3);
      const back = folds.reduce((sum, { at, run }, n) => { const from = at + Math.sin(time * .21 + n * 2 + lane) * .35; return sum + rise((u - from) * 5) - rise((u - from - run) * 5); }, 0);
      const loose = THREE.MathUtils.smoothstep(u, .5, 5);
      const angle = back * 2.72 + Math.sin(u * .62 - time * .55 + lane * .7) * .34 * loose;
      x += Math.cos(angle) * step;
      z -= Math.sin(angle) * step;
      y += (Math.sin(u * .5 - time * .4 + lane * .25) * .17 * loose + back * .42) * step;
    }
    for (let i = 0; i <= STEPS; i++) {
      point(i * step, spot);
      const wide = broad(i * step);
      for (let j = 0; j < rows; j++) {
        const k = i * rows + j, side = (j - 1) * .5 * wide;
        // The end is cut like a swallow's tail.
        const u = i === STEPS && j === 1 ? Math.max(0, i * step - .55) : i * step;
        if (u !== i * step) point(u, spot);
        position.setXYZ(k, spot.at.x + spot.up.x * side, spot.at.y + spot.up.y * side, spot.at.z + spot.up.z * side);
        if (u !== i * step) point(i * step, spot);
        normal.setXYZ(k, spot.out.x, spot.out.y, spot.out.z);
        uv.setXY(k, u / PRINT + flow, j / 2);
      }
    }
    position.needsUpdate = normal.needsUpdate = uv.needsUpdate = true;
  }
  return { mesh, update, point };
}

/** A strip of colored paper that rides on a scroll, and can leave it to shrink into one place. */
export function createSlip(map: THREE.Texture, tones: Tones, long: number, wide: number) {
  const steps = 30;
  const position = new THREE.BufferAttribute(new Float32Array((steps + 1) * 6), 3).setUsage(THREE.DynamicDrawUsage);
  const normal = new THREE.BufferAttribute(new Float32Array((steps + 1) * 6), 3).setUsage(THREE.DynamicDrawUsage);
  const uv: number[] = [], index: number[] = [];
  for (let i = 0; i <= steps; i++) { uv.push(i / steps, 0, i / steps, 1); if (i < steps) { const a = i * 2; index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } }
  const geometry = new THREE.BufferGeometry().setAttribute('position', position).setAttribute('normal', normal).setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)).setIndex(index);
  const mesh = new THREE.Mesh(geometry, paper(tones, { flat: false, map }));
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const spot: Point = { at: new THREE.Vector3(), up: new THREE.Vector3(), out: new THREE.Vector3() };
  const place = new THREE.Vector3(), way = new THREE.Vector3();
  /** Starts `from` along the scroll. `gone` is how far it has come toward `home`, from 0 to 1. */
  function update(scroll: ReturnType<typeof createScroll>, from: number, gone: number, home: THREE.Vector3) {
    const root = scroll.mesh.parent!, scale = root.scale.x;
    const e = gone * gone * (3 - 2 * gone), size = 1 - e;
    for (let i = 0; i <= steps; i++) {
      const along = i / steps;
      scroll.point(from + along * long, spot);
      way.copy(spot.out).transformDirection(root.matrixWorld);
      for (const j of [0, 1]) {
        place.copy(spot.at).addScaledVector(spot.up, (j - .5) * wide * broad(from + along * long)).addScaledVector(spot.out, .06).applyMatrix4(root.matrixWorld);
        // It lifts toward the viewer on its way.
        place.x = mix(place.x, home.x + (along - .5) * long * scale * size, e);
        place.y = mix(place.y, home.y + (j - .5) * wide * scale * size, e);
        place.z = mix(place.z, home.z, e) + Math.sin(e * Math.PI) * 1.6;
        position.setXYZ(i * 2 + j, place.x, place.y, place.z);
        normal.setXYZ(i * 2 + j, way.x, way.y, way.z);
      }
    }
    position.needsUpdate = normal.needsUpdate = true;
  }
  return { mesh, update };
}
