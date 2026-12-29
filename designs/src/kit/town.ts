import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { paper, TONES } from './paper.js';

/** Always the same "random" numbers, so the town never changes between visits. */
export function dice(seed: number) {
  return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
}

const arch = (w: number, h: number) => {
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, 0); shape.lineTo(w / 2, 0); shape.lineTo(w / 2, h - w / 2); shape.absarc(0, h - w / 2, w / 2, 0, Math.PI, false); shape.lineTo(-w / 2, 0);
  return new THREE.ShapeGeometry(shape, 8);
};
const plain = (geometry: THREE.BufferGeometry) => { const flat = geometry.index ? geometry.toNonIndexed() : geometry; flat.deleteAttribute('uv'); return flat; };

/** Bethlehem as folded paper: flat roofs climbing a hill, a few domes, and the bell tower. It is 18 wide, and stands on y = 0. Every window is lit until `glow` says otherwise. */
export function createTown() {
  const root = new THREE.Group();
  const roll = dice(11);
  const stone: THREE.BufferGeometry[] = [], trees: THREE.BufferGeometry[] = [], lights: THREE.BufferGeometry[] = [];
  const hill = (x: number) => 1.15 * Math.exp(-((x - 4.4) ** 2) / 9) + .7 * Math.exp(-((x + 4.6) ** 2) / 7) + .1;
  const box = (w: number, h: number, d: number, x: number, y: number, z: number) => void stone.push(plain(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z)));
  const dome = (r: number, x: number, y: number, z: number) => void stone.push(plain(new THREE.SphereGeometry(r, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, y, z)));
  const light = (w: number, h: number, x: number, y: number, z: number) => void lights.push(plain(arch(w, h).translate(x, y, z + .012)));

  for (let row = 0; row < 4; row++) {
    const z = -2.4 + row * .95, drop = row * .36;
    for (let x = -9.4 + roll() * .5; x < 9.4;) {
      const w = .55 + roll() * .7, tall = .55 + roll() * .55, middle = x + w / 2;
      const base = hill(middle) * (1 - row * .16) - drop + .55;
      if (Math.abs(middle - 4.4) > .9 || row > 1) {
        box(w, tall + 3, .8, middle, base - 3, z);
        // The low wall around a flat roof.
        box(w + .05, .07, .85, middle, base + tall, z);
        const kind = roll();
        if (kind > .84) dome(w * .34, middle, base + tall + .06, z);
        else if (kind > .62) box(w * .45, .3, .45, middle - w * .2, base + tall + .06, z - .1);
        const windows = w > .9 ? 3 : w > .7 ? 2 : 1;
        for (let i = 0; i < windows; i++) if (roll() > .42) light(.105, .21, middle + (i - (windows - 1) / 2) * .28, base + tall * .42, z + .4);
      }
      if (roll() > .8) { const h = .9 + roll() * .7; trees.push(plain(new THREE.ConeGeometry(.13, h, 7).translate(x + w + .1, base + h / 2 - .1, z + .5))); x += .22; }
      x += w + .03;
    }
  }
  // The church, on top of the hill.
  const top = hill(4.4) + .5;
  box(1.7, 4.15, 1, 4.5, top - 3.2, -2.2);
  dome(.5, 4.8, top + .95, -2.1);
  box(.5, 5.5, .5, 3.55, top - 3.2, -1.9);
  box(.6, .08, .6, 3.55, top + 2.3, -1.9);
  stone.push(plain(new THREE.ConeGeometry(.4, .55, 4, 1).rotateY(Math.PI / 4).translate(3.55, top + 2.65, -1.9)));
  light(.2, .46, 3.55, top + 1.6, -1.64);
  for (const x of [4.25, 4.75, 5.22]) light(.17, .42, x, top + .3, -1.7);

  const put = (parts: THREE.BufferGeometry[], material: THREE.Material, shade: boolean) => {
    const mesh = new THREE.Mesh(mergeGeometries(parts), material);
    mesh.castShadow = mesh.receiveShadow = shade;
    root.add(mesh);
    return mesh;
  };
  put(stone, paper(TONES.navy), true);
  put(trees, paper(TONES.night), true);
  const panes = put(lights, new THREE.MeshBasicMaterial({ vertexColors: true }), false).geometry;
  const colors = new THREE.BufferAttribute(new Float32Array(panes.getAttribute('position').count * 3), 3);
  panes.setAttribute('color', colors);
  const starts = lights.reduce<number[]>((all, { attributes }) => [...all, all.at(-1)! + attributes.position.count], [0]);
  const lit = new THREE.Color('#ffce1b'), dark = new THREE.Color('#14296f'), tone = new THREE.Color();
  /** How brightly one window is lit, from 0 to 1. */
  function glow(pane: number, share: number) {
    tone.copy(dark).lerp(lit, share);
    for (let i = starts[pane]; i < starts[pane + 1]; i++) colors.setXYZ(i, tone.r, tone.g, tone.b);
    colors.needsUpdate = true;
  }
  lights.forEach((_, pane) => glow(pane, 1));
  return { root, width: 18, church: 4.4, glow, panes: lights.length, /** The window at the top of the bell tower. */ tower: lights.length - 4 };
}
