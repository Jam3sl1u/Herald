import * as THREE from 'three';
import { paper, TONES } from './paper.js';

/** How many points a paper star has: 18 with a square foot and 8 with a triangular one. */
export const RAYS = 26;
const FAR = 1 + Math.SQRT2;
const SIZE = .56 / FAR;

/** The flat faces of the ball in the middle, each with its corners in order. */
const FACES = (() => {
  const corners: THREE.Vector3[] = [];
  for (const far of [0, 1, 2]) for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) {
    const at = [a, b, c]; at[far] *= FAR;
    corners.push(new THREE.Vector3(...(at as [number, number, number])));
  }
  const ways: THREE.Vector3[] = [];
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) ways.push(new THREE.Vector3(x, y, z).normalize());
  const faces = ways.map(way => {
    const most = Math.max(...corners.map(corner => corner.dot(way)));
    const own = corners.filter(corner => corner.dot(way) > most - .01);
    const side = own[0].clone().addScaledVector(way, -own[0].dot(way)).normalize(), up = new THREE.Vector3().crossVectors(way, side);
    return { way, corners: own.sort((a, b) => Math.atan2(a.dot(up), a.dot(side)) - Math.atan2(b.dot(up), b.dot(side))).map(corner => corner.clone().multiplyScalar(SIZE)) };
  });
  // Each next point is the one farthest from those already out, so a half-grown star is still even.
  const order = [faces.find(({ way }) => way.y === 1)!];
  while (order.length < RAYS) order.push(faces.filter(face => !order.includes(face)).reduce((best, face) => {
    const room = ({ way }: typeof face) => Math.min(...order.map(done => done.way.angleTo(way)));
    return room(face) > room(best) + .001 ? face : best;
  }));
  return order;
})();

/** A folded paper star, like the ones hung at Christmas. `grown` holds how far out each point is, from 0 to 1. */
export function createStar() {
  const root = new THREE.Group();
  const grown = new Float32Array(RAYS);
  const sheet = (tones: keyof typeof TONES, faces: typeof FACES) => {
    const geometry = new THREE.BufferGeometry();
    const place = new THREE.BufferAttribute(new Float32Array(faces.reduce((sum, { corners }) => sum + corners.length * 9, 0)), 3);
    geometry.setAttribute('position', place);
    const mesh = new THREE.Mesh(geometry, paper(TONES[tones]));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    root.add(mesh);
    return { faces, place };
  };
  const sheets = [sheet('yellow', FACES.filter(({ corners }) => corners.length === 4)), sheet('pale', FACES.filter(({ corners }) => corners.length === 3))];
  const core = new THREE.BufferGeometry();
  core.setAttribute('position', new THREE.Float32BufferAttribute(FACES.flatMap(({ corners }) => corners.slice(1, -1).flatMap((_, i) => [corners[0], corners[i + 1], corners[i + 2]].flatMap(({ x, y, z }) => [x, y, z]))), 3));
  core.computeVertexNormals();
  const ball = new THREE.Mesh(core, paper(TONES.navy));
  ball.castShadow = ball.receiveShadow = true;
  ball.scale.setScalar(.995);
  root.add(ball);

  const tip = new THREE.Vector3();
  function update() {
    for (const { faces, place } of sheets) {
      let i = 0;
      for (const { way, corners } of faces) {
        const out = grown[FACES.findIndex(face => face.way === way)];
        tip.copy(way).multiplyScalar(.56 + out * (corners.length === 4 ? 1.5 : 1.25));
        corners.forEach((corner, k) => {
          const next = corners[(k + 1) % corners.length];
          // A point that is not out yet folds away to nothing.
          const show = out > .004 ? 1 : 0;
          place.setXYZ(i++, corner.x * show, corner.y * show, corner.z * show);
          place.setXYZ(i++, next.x * show, next.y * show, next.z * show);
          place.setXYZ(i++, tip.x * show, tip.y * show, tip.z * show);
        });
      }
      place.needsUpdate = true;
    }
  }
  update();
  return { root, grown, update };
}
