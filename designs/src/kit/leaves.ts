import * as THREE from 'three';
import { DEFAULT_POINTS, type PointRule, type RuleName } from '../rules/rules.js';

/** Shapes cut from sheet steel, as points on a closed curve. */
const CUTS: [number, number][][] = [
  [[0, 1], [.35, .45], [.55, -.2], [.35, -.8], [0, -1], [-.35, -.8], [-.55, -.2], [-.35, .45]],
  [[-.9, .1], [-.3, .5], [.5, .62], [1, .9], [.85, .2], [.35, -.45], [-.3, -.6], [-.8, -.35]],
  [[-.9, .2], [-.5, .75], [.1, .5], [.6, .7], [1, .15], [.7, -.5], [.1, -.35], [-.45, -.65], [-.95, -.3]],
  [[-1, .5], [-.3, .62], [.42, .24], [.92, -.7], [.6, -.88], [.05, -.24], [-.5, 0], [-1.02, .08]],
  [[-1, -.6], [-.2, -.5], [.5, -.55], [1, -.5], [.55, 0], [.25, .9], [-.1, .35], [-.5, -.1]],
  [[1, 0], [.71, .71], [0, 1], [-.71, .71], [-1, 0], [-.71, -.71], [0, -1], [.71, -.71]],
  [[-1, 0], [-.4, .42], [.3, .5], [1, .1], [.4, -.3], [-.4, -.35]],
  [[-.8, .8], [.2, .55], [.95, .65], [.5, -.1], [.05, -.95], [-.35, -.1]],
];

export type Group = 'core' | 'everyday' | 'supporting' | 'automatic';
export const GROUP: Record<RuleName, Group> = {
  repeat_many: 'core', pricey_giveaway: 'core', money_bait: 'core', unknown_link: 'core', new_member_image: 'core', repeat_two: 'core', mass_ping: 'core', disguised: 'core',
  giveaway: 'everyday', selling: 'everyday', off_platform: 'supporting', asks_dm: 'supporting', pressure: 'supporting',
  fake_site: 'automatic', link_mismatch: 'automatic', harmful_word: 'automatic',
};
const CUT_FOR: Record<RuleName, number> = {
  repeat_many: 2, pricey_giveaway: 1, money_bait: 5, unknown_link: 3, new_member_image: 7, repeat_two: 6, mass_ping: 4, disguised: 0,
  giveaway: 1, selling: 7, off_platform: 6, asks_dm: 0, pressure: 5, fake_site: 4, link_mismatch: 3, harmful_word: 7,
};

/** The outline of a rule's leaf. Its area matches the rule's points, so 40 looks twice as big as 20. */
export function outline(rule: RuleName, points = GROUP[rule] === 'automatic' ? 75 : DEFAULT_POINTS[rule as PointRule]): THREE.Vector2[] {
  const curve = new THREE.CatmullRomCurve3(CUTS[CUT_FOR[rule]].map(([x, y]) => new THREE.Vector3(x, y, 0)), true, 'centripetal');
  const dots = curve.getPoints(72).slice(0, -1).map(({ x, y }) => new THREE.Vector2(x, y));
  const scale = Math.sqrt((points / 45) * .52 / Math.abs(THREE.ShapeUtils.area(dots)));
  return dots.map(dot => dot.multiplyScalar(scale));
}

export const toPath = (dots: THREE.Vector2[], scale = 100) => `${dots.map(({ x, y }, i) => `${i ? 'L' : 'M'}${(x * scale).toFixed(1)} ${(-y * scale).toFixed(1)}`).join('')}Z`;

export function plate(dots: THREE.Vector2[], thickness = .035) {
  const shape = new THREE.Shape(dots);
  return new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: true, bevelSize: .012, bevelThickness: .01, bevelSegments: 2, curveSegments: 1 }).translate(0, 0, -thickness / 2);
}
