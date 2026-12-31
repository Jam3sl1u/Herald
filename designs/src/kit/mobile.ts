import * as THREE from 'three';
import type { RuleName } from '../rules/rules.js';
import { GROUP, outline, plate, type Group } from './leaves.js';

type Arm = { turn: THREE.Group; tilt: THREE.Group; end: THREE.Vector3; angle: number; speed: number; rest: number; phase: number; side: number; next: Arm | null; hook: THREE.Vector3 };
type Leaf = { mesh: THREE.Mesh; size: number; goal: number };
type Falling = { mesh: THREE.Mesh; speed: THREE.Vector3; spin: THREE.Vector3 };

const wire = new THREE.MeshStandardMaterial({ color: '#15171a', roughness: .45, metalness: .5 });

function rod(from: THREE.Vector3, to: THREE.Vector3, bow: number, thick = .011) {
  const middle = from.clone().lerp(to, .5).add(new THREE.Vector3(0, bow, 0));
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(from, middle, to), 28, thick, 7), wire);
  mesh.castShadow = true;
  return mesh;
}

/** A hanging mobile. Its far side carries one leaf for each rule a post set off, and sinks as the points add up. */
export function createMobile(paint: Record<Group, string>, weight = '#15171a') {
  const root = new THREE.Group();
  const steel = Object.fromEntries(Object.entries(paint).map(([group, color]) => [group, new THREE.MeshStandardMaterial({ color, roughness: .5, metalness: .05, side: THREE.DoubleSide })])) as Record<Group, THREE.MeshStandardMaterial>;
  const leaves = new Map<RuleName, Leaf>();
  const falling: Falling[] = [];
  let arms: Arm[] = [];

  const line = new THREE.Mesh(new THREE.CylinderGeometry(.007, .007, 12, 6), wire);
  line.position.y = 6;
  root.add(line);
  const ballast = new THREE.Mesh(plate(outline('repeat_many', 88)), new THREE.MeshStandardMaterial({ color: weight, roughness: .42, metalness: .15 }));
  ballast.castShadow = true;

  function leafFor(rule: RuleName, points: number): Leaf {
    let leaf = leaves.get(rule);
    if (!leaf) {
      const mesh = new THREE.Mesh(plate(outline(rule, points || 75)), steel[GROUP[rule]]);
      mesh.castShadow = true;
      mesh.name = rule;
      leaf = { mesh, size: 0, goal: 1 };
      leaves.set(rule, leaf);
    }
    return leaf;
  }

  /** `side` is the end that the next arm hangs from. Alternating it keeps the whole mobile compact. */
  function arm(left: number, right: number, bow: number, index: number, side = 1): Arm {
    const turn = new THREE.Group();
    const tilt = new THREE.Group();
    turn.add(tilt);
    tilt.add(rod(new THREE.Vector3(-left * side, 0, 0), new THREE.Vector3(right * side, 0, 0), bow));
    return { turn, tilt, end: new THREE.Vector3(right * side, 0, 0), side, angle: arms[index]?.angle ?? 0, speed: arms[index]?.speed ?? 0, rest: 0, phase: index * 1.9, next: null, hook: new THREE.Vector3(0, .34, 0) };
  }

  /** Hangs one leaf per rule. `total` sets how far the whole thing tips. */
  function load(reasons: { rule: RuleName; points: number }[], total: number, automatic = false) {
    const order = [...reasons].sort((a, b) => (b.points || 75) - (a.points || 75));
    const wanted = new Set(order.map(reason => reason.rule));
    for (const [rule, leaf] of leaves) if (!wanted.has(rule)) { leaf.mesh.removeFromParent(); leaves.delete(rule); }
    const gained = order.some(({ rule }) => !leaves.has(rule));

    const next: Arm[] = [];
    const main = arm(1.7, 1.9, .16, 0);
    ballast.position.set(-1.7, -.52, 0);
    main.tilt.add(ballast);
    next.push(main);
    let parent = main;
    order.forEach(({ rule, points }, i) => {
      const leaf = leafFor(rule, points);
      const side = i % 2 ? 1 : -1;
      const last = i === order.length - 1;
      const size = Math.sqrt((points || 75) / 45);
      const hold = last && order.length > 1 ? null : arm(.5 + size * .6, last ? .5 : 1.15 - i * .06, .12, i + 1, -side);
      const drop = i ? .5 : .55;
      if (hold) {
        hold.turn.position.copy(parent.end);
        hold.tilt.add(leaf.mesh);
        leaf.mesh.position.set((.5 + size * .6) * side, -size * .4, 0);
        leaf.mesh.rotation.set(0, 0, side * .22);
        const string = rod(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, drop, 0), 0, .006);
        hold.turn.add(string);
        hold.hook.set(0, drop, 0);
        hold.rest = (last ? .3 : .1) * side;
        parent.next = hold;
        parent.turn.add(hold.turn);
        next.push(hold);
        parent = hold;
      } else {
        parent.tilt.add(leaf.mesh);
        leaf.mesh.position.set(parent.end.x, -size * .42, 0);
        leaf.mesh.rotation.set(0, 0, -parent.side * .3);
      }
    });
    arms[0]?.turn.removeFromParent();
    arms = next;
    root.add(main.turn);
    const load = automatic ? Math.max(total, 80) : total;
    main.rest = THREE.MathUtils.lerp(.2, -.32, Math.min(load, 110) / 110);
    if (gained) main.speed -= .5;
  }

  /** Cuts every leaf loose. */
  function drop() {
    for (const [, { mesh }] of leaves) {
      root.updateWorldMatrix(true, true);
      root.attach(mesh);
      falling.push({ mesh, speed: new THREE.Vector3((Math.random() - .5) * .8, .6 + Math.random() * .5, Math.random() * .7), spin: new THREE.Vector3(Math.random() * 3, Math.random() * 3, Math.random() * 3 - 1.5) });
    }
    leaves.clear();
    load([], 0);
    if (arms[0]) arms[0].speed += 1.4;
  }

  function update(dt: number, time: number, breeze = 0) {
    arms.forEach((part, i) => {
      if (dt >= 1) { part.angle = part.rest; part.speed = 0; } else {
        part.speed += (-(i ? 20 : 9) * (part.angle - part.rest) - (i ? 1.5 : 1.15) * part.speed) * dt;
        part.angle += part.speed * dt;
      }
      part.tilt.rotation.z = part.angle + Math.sin(time * .5 + part.phase) * .012;
      part.turn.rotation.y = Math.sin(time * (.16 + i * .045) + part.phase) * (i ? .55 : .26) + breeze * (i ? .35 : .2);
      if (part.next) part.next.turn.position.set(Math.cos(part.angle) * part.end.x, Math.sin(part.angle) * part.end.x - part.next.hook.y, 0);
    });
    for (const [, leaf] of leaves) {
      leaf.size = dt >= 1 ? 1 : leaf.size + (leaf.goal - leaf.size) * (1 - Math.exp(-6 * dt));
      leaf.mesh.scale.setScalar(Math.max(leaf.size, .001));
    }
    for (let i = falling.length - 1; i >= 0; i--) {
      const { mesh, speed, spin } = falling[i];
      speed.y -= 9.8 * dt;
      mesh.position.addScaledVector(speed, dt);
      mesh.rotation.x += spin.x * dt; mesh.rotation.y += spin.y * dt; mesh.rotation.z += spin.z * dt;
      if (mesh.position.y < -14 || dt >= 1) { mesh.removeFromParent(); mesh.geometry.dispose(); falling.splice(i, 1); }
    }
  }
  return { root, load, drop, update };
}
