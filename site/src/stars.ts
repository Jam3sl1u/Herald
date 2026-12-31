import * as THREE from 'three';
import { ease, small, still } from './motion.js';
import { dice } from './town.js';

type Box = { x: number; y: number; w: number; h: number };

/** Small paper stars that turn on their threads, for a camera `far` from the page. They hang `deep` behind it. A star folds away while there are words in front of it. */
export function createStars(far: number, deep: number) {
  const roll = dice(23), grow = (far + deep) / far;
  const specks = Array.from({ length: small ? 46 : 96 }, () => ({ u: roll(), v: roll(), size: .035 + roll() ** 4 * .13, spin: roll() * 6, pace: .15 + roll() * .5, yellow: roll() > .6, shown: 1 }));
  const points = Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2, r = i % 2 ? .24 : 1; return [Math.sin(a) * r, Math.cos(a) * r * 1.25, 0]; });
  const diamond = new THREE.BufferGeometry();
  diamond.setAttribute('position', new THREE.Float32BufferAttribute(points.flatMap((point, i) => [0, 0, 0, ...points[(i + 1) % 8], ...point]), 3));
  const root = new THREE.InstancedMesh(diamond, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), specks.length);
  root.frustumCulled = false;
  specks.forEach((each, i) => root.setColorAt(i, new THREE.Color(each.yellow ? '#ffce1b' : '#c9d3fa')));
  const one = new THREE.Matrix4(), place = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3(), way = new THREE.Euler();
  return {
    root,
    /** `drift` is how far the reader has come, and `words` are the boxes to keep clear, in scene units. */
    update(dt: number, time: number, broad: number, tall: number, drift: number, words: Box[]) {
      specks.forEach((each, i) => {
        const x = (each.u - .5) * (broad + 1);
        const y = ((((each.v * (tall + 1) + drift * (.6 + each.size * 5)) % (tall + 1)) + tall + 1) % (tall + 1)) - tall / 2 - .5;
        const open = Number(!words.some(box => Math.abs(x - box.x) < box.w / 2 + .12 && Math.abs(y - box.y) < box.h / 2 + .12));
        each.shown = still ? open : ease(each.shown, open, 9, dt);
        one.compose(place.set(x * grow, y * grow, -deep), turn.setFromEuler(way.set(0, still ? .4 : each.spin + time * each.pace, 0)), size.setScalar(each.size * 1.02 * grow * each.shown));
        root.setMatrixAt(i, one);
      });
      root.instanceMatrix.needsUpdate = true;
    },
  };
}
