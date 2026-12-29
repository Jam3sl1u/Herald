import * as THREE from 'three';
import type { Level } from '../rules/score.js';
import { drawArms, type Bearing, type Tinctures } from './arms.js';
import { drawn, type Stage } from './stage.js';

/** Engravers showed colors with line patterns: upright lines, slanted lines, dots. Each level keeps its own here. */
const HATCH: Record<Level | 'none', number> = { none: 3, low: 2, medium: 1, high: 0 };
const W = 720, H = 1040;

const VERTEX = /* glsl */ `
  uniform float uTime, uWind, uPhase, uDrop;
  varying vec2 vUv; varying vec3 vNormal2;
  vec3 cloth(vec2 at) {
    float free = 1.0 - at.y;
    float t = uTime * 1.5 + uPhase;
    float sway = free * free * (.5 + .5 * abs(uWind));
    float z = sin(at.x * 5.2 + free * 2.4 - t * 1.3) * .16 * free + sin(at.x * 9.0 - free * 5.0 - t * 2.1) * .05 * free + sin(t * .7) * .22 * sway;
    float x = uWind * .34 * free * free + sin(t * .6 + free * 2.0) * .04 * free;
    return vec3((at.x - .5) * 1.44 + x, -free * 2.08 * uDrop + .02 * z, z);
  }
  void main() {
    vUv = uv;
    vec3 here = cloth(uv);
    vec3 right = cloth(uv + vec2(.01, 0.0)) - here;
    vec3 up = cloth(uv + vec2(0.0, .01)) - here;
    vNormal2 = normalize(normalMatrix * cross(right, up));
    gl_Position = projectionMatrix * modelViewMatrix * vec4(here, 1.0);
  }`;
const FRAGMENT = /* glsl */ `
  uniform sampler2D uArms, uNext; uniform float uHatch, uWipe;
  varying vec2 vUv; varying vec3 vNormal2;
  void main() {
    // Cut to a banner with two tails.
    float tail = .13 * (1.0 - abs(vUv.x - .5) * 2.0);
    if (vUv.y < tail) discard;
    float edge = vUv.y + sin(vUv.x * 9.0) * .02;
    vec3 color = mix(texture2D(uArms, vUv).rgb, texture2D(uNext, vUv).rgb, step(1.0 - uWipe * 1.06, edge));
    vec3 normal = normalize(vNormal2) * (gl_FrontFacing ? 1.0 : -1.0);
    float light = dot(normal, normalize(vec3(-.5, .35, .8)));
    float dark = clamp((.93 - light) * 1.25, .1, .82);
    vec2 at = vUv * vec2(${W}.0, ${H}.0) / 9.0;
    float line;
    if (uHatch < .5) line = abs(fract(at.x) - .5) * 2.0;
    else if (uHatch < 1.5) line = abs(fract((at.x + at.y) * .7071) - .5) * 2.0;
    else if (uHatch < 2.5) line = length(fract(at) - .5) * 1.6;
    else line = abs(fract(at.y) - .5) * 2.0;
    float soft = fwidth(line) + .02;
    float ink = 1.0 - smoothstep(dark - soft, dark + soft, line);
    gl_FragColor = vec4(mix(color, color * vec3(.52, .46, .52), ink), 1.0);
    #include <colorspace_fragment>
  }`;

/** A cloth banner that carries the arms of a post and shades itself with engraved lines. */
export function createBanner(stage: Stage, tinctures: Record<Level | 'none', Tinctures>, pole = '#17121a') {
  const root = new THREE.Group();
  const blank = drawn(4, 4, ctx => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 4, 4); });
  const uniforms = { uTime: { value: 0 }, uWind: { value: 0 }, uPhase: { value: Math.random() * 6 }, uDrop: { value: 1 }, uArms: { value: blank as THREE.Texture }, uNext: { value: blank as THREE.Texture }, uHatch: { value: 0 }, uWipe: { value: 0 } };
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.44, 2.08, 48, 64), new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide }));
  cloth.frustumCulled = false;
  const wood = new THREE.MeshBasicMaterial({ color: pole });
  const bar = new THREE.Mesh(new THREE.CapsuleGeometry(.028, 1.62, 6, 12), wood);
  bar.rotation.z = Math.PI / 2;
  root.add(cloth, bar, ...[-.83, .83].map(x => { const knob = new THREE.Mesh(new THREE.SphereGeometry(.062, 20, 14), wood); knob.position.x = x; return knob; }));

  function set(bearing: Bearing, wipe = true) {
    const texture = drawn(W, H, ctx => drawArms(ctx, W, H, bearing, tinctures[bearing.level]), stage.renderer);
    if (uniforms.uArms.value !== blank && uniforms.uArms.value !== uniforms.uNext.value) uniforms.uArms.value.dispose();
    uniforms.uArms.value = wipe ? uniforms.uNext.value : texture;
    uniforms.uNext.value = texture;
    uniforms.uWipe.value = wipe ? 0 : 1;
    uniforms.uHatch.value = HATCH[bearing.level];
  }
  function update(dt: number, time: number, wind: number) {
    uniforms.uTime.value = time;
    uniforms.uWind.value += (wind - uniforms.uWind.value) * (1 - Math.exp(-2 * dt));
    uniforms.uWipe.value = Math.min(1, uniforms.uWipe.value + dt * 1.6);
  }
  return { root, set, update, uniforms };
}
