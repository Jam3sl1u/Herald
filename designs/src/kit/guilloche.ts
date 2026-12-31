import * as THREE from 'three';

/** One ring of interlaced lines, as on a banknote: `lines` curves share a wave and each is shifted a little. */
export type Ring = { lines: number; radius: number; depth: number; waves: number; swell: number; swells: number; twist?: number };

const TAU = Math.PI * 2;

/** The same ring as an SVG path, for notes that are part of the page. */
export function ringPath(ring: Ring, size: number, cx: number, cy: number, steps = 260): string {
  let path = '';
  for (let line = 0; line < ring.lines; line++) {
    const shift = (line / ring.lines) * TAU;
    for (let i = 0; i <= steps; i++) {
      const angle = (i / steps) * TAU;
      const r = size * (ring.radius + ring.depth * (1 + ring.swell * Math.sin(ring.swells * angle)) * Math.sin(ring.waves * angle + shift));
      path += `${i ? 'L' : 'M'}${(cx + r * Math.cos(angle)).toFixed(1)} ${(cy + r * Math.sin(angle)).toFixed(1)}`;
    }
  }
  return path;
}

const RING_VERTEX = /* glsl */ `
  attribute float turn; attribute float shift;
  uniform float uRadius, uDepth, uWaves, uSwell, uSwells, uTwist, uTime, uGrow;
  varying float vShift;
  void main() {
    float a = turn * 6.2831853;
    float r = uRadius + uDepth * (1.0 + uSwell * sin(uSwells * a - uTime * .2)) * sin(uWaves * a + shift * 6.2831853 + uTime);
    a += uTwist * r;
    vShift = shift;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(cos(a) * r * uGrow, sin(a) * r * uGrow, 0.0, 1.0);
  }`;

/** Shared by everything printed on the page: iris-printed inks that glow where the lamp falls. */
export const LAMP = /* glsl */ `
  uniform vec2 uLamp; uniform float uReach, uPixel, uHeight;
  float lamp() { return 1.0 - smoothstep(.62, .98, distance(vec2(gl_FragCoord.x, uHeight - gl_FragCoord.y), uLamp * uPixel) / (uReach * uPixel)); }`;

export type LampUniforms = { uLamp: { value: THREE.Vector2 }; uReach: { value: number }; uPixel: { value: number }; uHeight: { value: number }; uWidth: { value: number } };
export const lampUniforms = (): LampUniforms => ({ uLamp: { value: new THREE.Vector2(-999, -999) }, uReach: { value: 210 }, uPixel: { value: 1 }, uHeight: { value: 1 }, uWidth: { value: 1 } });

export function ringMesh(ring: Ring, lamp: LampUniforms, inks: [string, string, string], glow: [string, string], strength = .8, steps = 1100) {
  const turn = new Float32Array(ring.lines * steps * 2);
  const shift = new Float32Array(ring.lines * steps * 2);
  for (let line = 0, at = 0; line < ring.lines; line++) {
    for (let i = 0; i < steps; i++) {
      for (const end of [i, i + 1]) { turn[at] = end / steps; shift[at++] = line / ring.lines; }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(turn.length * 3), 3));
  geometry.setAttribute('turn', new THREE.BufferAttribute(turn, 1));
  geometry.setAttribute('shift', new THREE.BufferAttribute(shift, 1));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthTest: false,
    uniforms: {
      ...lamp,
      uRadius: { value: ring.radius }, uDepth: { value: ring.depth }, uWaves: { value: ring.waves }, uSwell: { value: ring.swell }, uSwells: { value: ring.swells }, uTwist: { value: ring.twist ?? 0 },
      uTime: { value: 0 }, uGrow: { value: 1 }, uStrength: { value: strength },
      uInk: { value: inks.map(ink => new THREE.Color(ink).convertLinearToSRGB()) }, uGlow: { value: glow.map(ink => new THREE.Color(ink).convertLinearToSRGB()) },
    },
    vertexShader: RING_VERTEX,
    fragmentShader: /* glsl */ `
      ${LAMP}
      uniform float uWidth, uStrength; uniform vec3 uInk[3]; uniform vec3 uGlow[2];
      varying float vShift;
      void main() {
        float x = gl_FragCoord.x / uWidth + (gl_FragCoord.y / uHeight - .5) * .35;
        vec3 ink = mix(mix(uInk[0], uInk[1], smoothstep(.05, .5, x)), uInk[2], smoothstep(.5, .98, x));
        float lit = lamp();
        gl_FragColor = vec4(mix(ink, mix(uGlow[0], uGlow[1], abs(vShift * 2.0 - 1.0)), lit), uStrength * mix(1.0, .34, lit));
      }`,
  });
  const mesh = new THREE.LineSegments(geometry, material);
  mesh.frustumCulled = false;
  return mesh as THREE.LineSegments<THREE.BufferGeometry, THREE.ShaderMaterial>;
}
