import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fan, paper, pleated, TONES } from './paper.js';

const v = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);
const curve = (...points: THREE.Vector3[]) => new THREE.CatmullRomCurve3(points, false, 'centripetal');
const smooth = (a: number, b: number, t: number) => THREE.MathUtils.smoothstep(t, a, b);

/** One feather, 1 long and 1 wide, creased down the middle so that its halves catch the light differently. */
function feather() {
  const steps = 14, place: number[] = [], normal: number[] = [];
  const half = (t: number) => .5 * (.3 + .7 * Math.sin(Math.min(1, t * 1.25) * Math.PI / 2)) * Math.pow(1 - Math.pow(t, 5), .62);
  const lift = (t: number) => -.07 * t * t;
  for (const side of [-1, 1]) {
    const face = new THREE.Vector3(side * .34, 0, 1).normalize();
    for (let i = 0; i < steps; i++) {
      const a = i / steps, b = (i + 1) / steps;
      const ridge = (t: number) => [0, t, .05 + lift(t)], edge = (t: number) => [side * half(t), t, lift(t)];
      const corners = [ridge(a), edge(a), ridge(b), edge(a), edge(b), ridge(b)];
      // Both halves must wind the same way, or one would be lit from behind.
      for (const point of side > 0 ? corners : corners.reverse()) { place.push(...point); normal.push(face.x, face.y, face.z); }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(place, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  return geometry;
}

// A raised wing, seen from the side: the front edge climbs from the shoulder and curls back.
const ARM = curve(v(0, 0), v(-.16, .75), v(.1, 1.55), v(.75, 2.15), v(1.55, 2.4));
type Quill = { t: number; angle: number; long: number; wide: number; z: number; late: number };
/** Rows of feathers, from the long ones at the back to the short ones that cover the arm. */
function row(count: number, from: number, to: number, angles: [number, number], long: [number, number], wide: number, z: number, bulge = 0): Quill[] {
  return Array.from({ length: count }, (_, i) => {
    const s = i / (count - 1);
    return { t: from + (to - from) * s, angle: angles[0] + (angles[1] - angles[0]) * Math.pow(s, 1.15), long: long[0] + (long[1] - long[0]) * s + Math.sin(s * Math.PI) * bulge, wide, z: z + i * .0035 * Math.sign(z || 1), late: s };
  });
}
const LONG = [...row(12, 1, .52, [24, -28], [2.15, 1.95], .4, 0, .12), ...row(11, .5, .04, [-31, -74], [1.9, .95], .4, -.045)];
const COVER = [.07, -.12].flatMap(z => [...row(15, .99, .06, [18, -70], [1.15, .72], .33, z, .12), ...row(14, .985, .05, [26, -58], [.62, .4], .27, z * 1.6, .06)]);

/** Hair cut to the jaw, pleated like the robe and open at the face. */
function bob() {
  const shell = mergeVertices(new THREE.SphereGeometry(1, 44, 26).deleteAttribute('uv').deleteAttribute('normal'));
  const at = shell.getAttribute('position'), point = v(0, 0), keep: number[] = [], order = shell.getIndex()!;
  const face = (i: number) => { point.fromBufferAttribute(at, i); return point.x < -.3 - point.y * .12 && point.y < .62; };
  for (let i = 0; i < order.count; i += 3) { const three = [0, 1, 2].map(k => order.getX(i + k)); if (!three.every(face) && point.fromBufferAttribute(at, three[0]).y > -.93) keep.push(...three); }
  for (let i = 0; i < at.count; i++) {
    point.fromBufferAttribute(at, i);
    const strand = 1 + Math.cos(Math.atan2(point.z, point.x) * 22) * .035;
    const low = Math.max(0, -point.y);
    at.setXYZ(i, point.x * .3 * strand * (1 + low * .12) + .025 + low * .03, point.y * (point.y < 0 ? .4 : .345), point.z * .295 * strand * (1 + low * .1));
  }
  shell.setIndex(keep);
  shell.computeVertexNormals();
  return shell;
}

let parts: ReturnType<typeof build> | null = null;
/** Everything that all angels share. */
function build() {
  const day = TONES.navy;
  const yellow = paper(TONES.yellow, { day }), robe = paper(TONES.yellow, { day, sway: .2 }), pale = paper(TONES.pale, { flat: false });
  const smoothYellow = paper(TONES.yellow, { day, flat: false });

  // The robe streams back from the shoulders, narrow at the waist and wide at the hem.
  const spine = curve(v(-.02, .74), v(.12, .3), v(.34, -.25), v(.86, -.98), v(1.75, -1.5), v(2.95, -1.62));
  const wide = (t: number) => .27 - .07 * smooth(0, .16, t) + .22 * smooth(.16, .5, t) + .5 * smooth(.45, 1, t);
  const robeShape = pleated(spine, 13, 40, wide, t => .05 + .13 * smooth(.12, .7, t), .78, .13);
  // A pale lining shows past the hem.
  const under = curve(v(1.9, -1.53), v(2.5, -1.62), v(3, -1.62), v(3.42, -1.55));
  const lining = pleated(under, 11, 12, t => .4 + .42 * smooth(0, 1, t), () => .15, .74, .14);
  const sleeve = (z: number) => pleated(curve(v(0, .66, z), v(-.27, .5, z * 1.35), v(-.52, .56, z * 1.15), v(-.78, .82, z * .7)), 8, 14, t => .15 + .13 * smooth(.35, 1, t), t => .04 + .13 * smooth(.3, 1, t), .9, .05);
  const forearm = (z: number) => new THREE.TubeGeometry(curve(v(-.5, .6, z * 1.1), v(-.8, .86, z * .6), v(-1.08, 1.05, z * .3)), 10, .06, 12);

  // A long, straight herald's trumpet, along -x from the mouth.
  const profile = [[.03, 0], [.05, .05], [.03, .12], [.034, 1.4], [.075, 1.42], [.075, 1.5], [.036, 1.52], [.045, 2.9], [.09, 2.92], [.09, 3], [.055, 3.02], [.085, 3.6], [.14, 3.95], [.24, 4.2], [.43, 4.42], [.45, 4.44], [.41, 4.42]];
  const trumpet = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 28).rotateZ(Math.PI / 2);
  const hand = new THREE.SphereGeometry(.09, 16, 12).scale(1.25, .95, .9);

  const head = new THREE.SphereGeometry(.27, 32, 24).scale(.92, 1.14, .9);
  const nose = new THREE.ConeGeometry(.045, .15, 12).rotateZ(1.95).translate(-.265, -.02, 0);
  const neck = new THREE.CylinderGeometry(.1, .13, .34, 16).translate(.05, -.32, 0);
  return { yellow, robe, pale, smoothYellow, robeShape, sleeves: [sleeve(.24), sleeve(-.24)], lining, liningPaper: paper(TONES.pale, { sway: .26 }), trumpet, hands: mergeGeometries([forearm(.24), forearm(-.24), hand.clone().translate(-1.12, 1.07, .08), hand.clone().translate(-1.3, 1.08, -.06)]), face: mergeGeometries([head, nose, neck]), hair: bob(), halo: fan(.78, 26, .035), quill: feather() };
}

export type Pose = {
  /** 0 folds the wings back together, 1 opens them wide. */
  spread: number;
  /** How far the trumpet drops from level, in degrees. */
  lower: number;
  /** 0 faces left, 1 faces right. */
  turn: number;
  tilt: number;
};

/** A herald angel in folded paper. It is about 7 wide and 6 high, centered on its own origin. */
export function createAngel() {
  parts ??= build();
  const p = parts;
  const root = new THREE.Group(), body = new THREE.Group(), horn = new THREE.Group();
  root.add(body);
  body.position.set(.65, -.75, 0);
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D = body) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  add(p.robeShape, p.robe);
  add(p.lining, p.liningPaper);
  const head = new THREE.Group();
  head.position.set(-.1, 1.22, 0);
  head.rotation.z = -.1;
  body.add(head);
  add(p.face, p.pale, head);
  add(p.hair, p.yellow, head);
  const halo = add(p.halo, p.yellow, body);
  halo.position.set(.02, 1.3, -.34);

  horn.position.set(-.02, .72, 0);
  body.add(horn);
  const arms = new THREE.Group();
  arms.position.set(.02, -.72, 0);
  horn.add(arms);
  for (const sleeve of p.sleeves) add(sleeve, p.yellow, arms);
  add(p.hands, p.pale, arms);
  const trumpet = add(p.trumpet, p.smoothYellow, arms);
  trumpet.position.set(-.37, 1.13, 0);
  trumpet.rotation.z = .02;
  const bell = new THREE.Object3D();
  bell.position.set(-4.5, 0, 0);
  trumpet.add(bell);

  const long = new THREE.InstancedMesh(p.quill, p.pale, LONG.length * 2);
  const cover = new THREE.InstancedMesh(p.quill, p.yellow, COVER.length * 2);
  for (const mesh of [long, cover]) { mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; body.add(mesh); }
  // The long feathers overlap too closely to shade each other cleanly.
  long.castShadow = false;

  const pose: Pose = { spread: 1, lower: 0, turn: 0, tilt: 0 };
  const wing = new THREE.Matrix4(), one = new THREE.Matrix4(), hinge = new THREE.Euler(0, 0, 0, 'YXZ');
  const spot = new THREE.Vector3(), turn = new THREE.Quaternion(), size = new THREE.Vector3(), twist = new THREE.Euler(0, 0, 0, 'ZYX');

  /** `beat` runs on with time; `lift` is how hard the wings push down, for when the angel climbs. */
  function update(beat: number, lift: number) {
    root.rotation.set(0, pose.turn * Math.PI, 0);
    body.rotation.z = pose.tilt;
    // The halo always faces the viewer, behind the head.
    const facing = Math.cos(root.rotation.y);
    halo.rotation.y = -root.rotation.y;
    halo.position.set(.02 - Math.sin(root.rotation.y) * -.3, 1.3, -.34 * facing);
    horn.rotation.z = THREE.MathUtils.degToRad(pose.lower);
    [1, -1].forEach((side, w) => {
      const open = pose.spread;
      const swing = Math.sin(beat) * (.05 + lift * .2);
      // The wing nearer the viewer opens a little, and the far one swings around behind the head. In a turn, they trade places.
      const near = (1 + side * facing) / 2;
      hinge.set(swing * side * .3, -side * THREE.MathUtils.lerp(.12 + open * 2.42, .1 + open * .3, near), -.5 * (1 - open) + swing + (near - .5) * -.08 * open);
      wing.makeRotationFromEuler(hinge).setPosition(.34, .42, side * .12);
      const lay = (mesh: THREE.InstancedMesh, quills: Quill[]) => quills.forEach((quill, i) => {
        // Feathers near the tip follow the arm a little late, which is what makes a wing look soft.
        const trail = Math.sin(beat - .9 - quill.late * -.8) * (.03 + lift * .13) * (1 - quill.late * .6);
        const folded = -78 + (quill.angle + 78) * .3;
        const angle = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(folded, quill.angle, .25 + open * .75) - 90) + trail;
        ARM.getPointAt(quill.t, spot).setZ(quill.z);
        twist.set(0, .16 * Math.sign(quill.z || 1), angle);
        one.compose(spot, turn.setFromEuler(twist), size.set(quill.wide * (.8 + open * .2), quill.long, quill.z < -.05 ? -1 : 1)).premultiply(wing);
        mesh.setMatrixAt(w * quills.length + i, one);
      });
      lay(long, LONG);
      lay(cover, COVER);
    });
    long.instanceMatrix.needsUpdate = cover.instanceMatrix.needsUpdate = true;
  }
  update(0, 0);
  return { root, pose, update, bell };
}
