import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ease } from './motion.js';
import { paper, TONES } from './paper.js';
import { dice } from './town.js';

const bare = (geometry: THREE.BufferGeometry) => { const flat = geometry.index ? geometry.toNonIndexed() : geometry; flat.deleteAttribute('uv'); return flat; };
const join = (...parts: THREE.BufferGeometry[]) => mergeGeometries(parts.map(bare));

/** A crumpled ball of paper. */
function fleece(seed: number) {
  const ball = new THREE.IcosahedronGeometry(1, 2), at = ball.getAttribute('position'), roll = dice(seed), moved = new Map<string, number>();
  for (let i = 0; i < at.count; i++) {
    const key = [at.getX(i), at.getY(i), at.getZ(i)].map(n => n.toFixed(2)).join();
    if (!moved.has(key)) moved.set(key, .88 + roll() * .24);
    const by = moved.get(key)!;
    at.setXYZ(i, at.getX(i) * by * .5, at.getY(i) * by * .36, at.getZ(i) * by * .34);
  }
  return ball.translate(0, .56, 0);
}
const leg = (x: number, z: number, long = .34) => new THREE.CylinderGeometry(.034, .028, long, 6).translate(x, long / 2, z);
const legs = (long?: number) => [[-.24, .13], [-.2, -.13], [.24, .13], [.2, -.13]].map(([x, z]) => leg(x, z, long));

/** A hill of sheep that face left, with one wolf among them. It is about 16 wide, and the wolf stands at the middle. */
export function createFlock(count: number) {
  const root = new THREE.Group();
  const pale = paper(TONES.pale), night = paper(TONES.night), navy = paper(TONES.navy);
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D) => { const mesh = new THREE.Mesh(geometry, material); mesh.castShadow = mesh.receiveShadow = true; parent.add(mesh); return mesh; };

  // Two hills cut from thick paper, one in front of the other.
  const top = (x: number, back: number) => (back ? 1.25 * Math.exp(-((x + 5) ** 2) / 26) + .9 * Math.exp(-((x - 6.5) ** 2) / 14) : .75 * Math.exp(-((x - .4) ** 2) / 34)) - .1;
  for (const back of [1, 0]) {
    const shape = new THREE.Shape([[-14, -6], [14, -6]].map(([x, y]) => new THREE.Vector2(x, y)));
    for (let x = 14; x >= -14; x -= .35) shape.lineTo(x, top(x, back));
    const depth = 1.5;
    add(new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2 - back * 1.7), back ? night : navy, root);
  }

  const roll = dice(5);
  const wool = new THREE.InstancedMesh(fleece(9), pale, count), skin = new THREE.InstancedMesh(join(
    ...legs(), new THREE.SphereGeometry(.145, 10, 8).scale(1.25, .95, .8).rotateZ(.5).translate(-.56, .66, 0),
    new THREE.ConeGeometry(.05, .2, 5).rotateX(1.7).translate(-.48, .74, .16), new THREE.ConeGeometry(.05, .2, 5).rotateX(-1.7).translate(-.48, .74, -.16),
  ), night, count);
  for (const mesh of [wool, skin]) { mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; root.add(mesh); }
  const sheep = Array.from({ length: count }, (_, i) => {
    const back = i % 3 === 2 ? 1 : 0;
    // Spread along the hill, with room left around the wolf.
    let x = -7.4 + (14.8 * (i + .5)) / count + (roll() - .5) * .6;
    const room = back ? 1.1 : 2;
    if (Math.abs(x) < room) x = Math.sign(x || 1) * (room + roll() * .5);
    return { x, y: top(x, back) - .02, z: back ? -1.7 + (roll() - .5) : (roll() - .5) * 1.1, size: (back ? .8 : 1) * (.85 + roll() * .25), way: roll() > .3 ? 1 : -1, beat: roll() * 9, hop: 0, wait: Math.abs(x) * .07 };
  });

  // The wolf wears a fleece that is too small for it.
  const wolf = new THREE.Group(), coat = new THREE.Group();
  const home = { x: 0, y: top(0, 0) - .02 };
  wolf.scale.setScalar(1.35);
  root.add(wolf);
  add(join(
    ...legs(.42), new THREE.SphereGeometry(1, 14, 8).scale(.6, .21, .19).translate(.04, .55, 0),
    // Neck, head, a short blunt snout, and two upright ears.
    new THREE.CylinderGeometry(.15, .2, .42, 8).rotateZ(.75).translate(-.52, .74, 0),
    new THREE.SphereGeometry(.2, 12, 8).scale(1, .95, .95).translate(-.7, .94, 0),
    new THREE.CylinderGeometry(.062, .125, .3, 8).rotateZ(1.72).translate(-.93, .87, 0),
    new THREE.SphereGeometry(.05, 8, 6).translate(-1.08, .885, 0),
    new THREE.ConeGeometry(.095, .32, 4).rotateZ(-.12).translate(-.62, 1.2, .1), new THREE.ConeGeometry(.095, .32, 4).rotateZ(-.12).translate(-.62, 1.2, -.1),
    // A thick tail that hangs down.
    new THREE.SphereGeometry(1, 10, 8).scale(.36, .11, .11).rotateZ(-.95).translate(.8, .34, 0),
  ), navy, wolf);
  const eye = new THREE.Mesh(new THREE.OctahedronGeometry(.05).scale(1.3, .75, 1), new THREE.MeshBasicMaterial({ color: '#ffce1b' }));
  for (const z of [.14, -.14]) { const one = eye.clone(); one.position.set(-.84, 1, z); wolf.add(one); }
  root.add(coat);
  add(fleece(9).scale(1.02, 1.12, 1.3).translate(.12, .2, 0), pale, coat);

  let gone = false, away = 0, off = 0;
  const one = new THREE.Matrix4(), spot = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3(), lean = new THREE.Euler();
  /** `calm` is true when nothing may move by itself. */
  function update(dt: number, time: number, calm: boolean) {
    off = calm ? Number(gone) : ease(off, Number(gone), gone ? 3.4 : 5, dt);
    away = calm ? Number(gone) : THREE.MathUtils.clamp(away + (gone ? dt * .62 : -dt * .9), 0, 1);
    const run = away * away * 11;
    wolf.position.set(home.x + run, top(home.x + run, 0) + Math.abs(Math.sin(run * 2.6)) * .26 * Math.min(1, run), .35);
    // It turns before it runs.
    wolf.rotation.set(0, Math.PI * THREE.MathUtils.smoothstep(away, .02, .3), Math.sin(run * 2.6) * .14 * Math.min(1, run));
    wolf.visible = away < .995;
    coat.position.set(home.x - off * .5, home.y + .06 + Math.sin(off * Math.PI) * 1.5 - off * .22, .35 + off * .55);
    coat.rotation.set(off * .5, off * .6, off * 1.9 - (off > .5 ? (off - .5) * 3.6 : 0));
    sheep.forEach((each, i) => {
      each.hop = Math.max(0, each.hop - dt);
      const up = each.hop > 0 && each.hop < .45 ? Math.sin((each.hop / .45) * Math.PI) * .34 : 0;
      const graze = calm ? 0 : Math.max(0, Math.sin(time * .55 + each.beat)) ** 4 * .13;
      one.compose(spot.set(each.x, each.y + up, each.z), turn.setFromEuler(lean.set(0, each.way > 0 ? .25 : Math.PI - .25, graze)), size.setScalar(each.size));
      wool.setMatrixAt(i, one);
      skin.setMatrixAt(i, one);
    });
    wool.instanceMatrix.needsUpdate = skin.instanceMatrix.needsUpdate = true;
  }
  update(0, 0, true);
  return {
    root, update,
    /** Sends the wolf away, or lets it back in. The sheep nearest to it jump first. */
    chase(now: boolean) { gone = now; if (now) for (const each of sheep) each.hop = .45 + each.wait; },
  };
}
