import * as THREE from 'three';

/** A flat paper disc, 1 in radius. It is a moon with phases, or, with `rays`, a sun with points. */
export function createMoon() {
  const uniforms = {
    /** 0 and 1 are full, .5 is new. */
    uPhase: { value: 0 }, uRays: { value: 0 }, uMarks: { value: 1 },
    uLit: { value: new THREE.Color('#ffce1b') }, uMark: { value: new THREE.Color('#f2b50f') }, uDark: { value: new THREE.Color('#1b3180') },
  };
  const root = new THREE.Mesh(new THREE.PlaneGeometry(2.04, 2.04), new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: 'varying vec2 vAt; void main() { vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uPhase, uRays, uMarks; uniform vec3 uLit, uMark, uDark; varying vec2 vAt;
      const float STEP = 0.0872665;
      float inside(float d) { float w = fwidth(d); return smoothstep(-w, w, d); }
      void main() {
        float r = length(vAt), a = atan(vAt.x, vAt.y) + 6.2831853;
        // A straight edge from each point to the valley beside it. Every other point is shorter.
        float n = floor(a / (STEP * 2.0) + .5), u = abs(a - n * STEP * 2.0);
        float tip = mod(n, 2.0) < .5 ? 1.0 : .88, low = .74;
        float star = tip * low * sin(STEP) / (tip * sin(u) + low * sin(STEP - u));
        float shape = inside(mix(1.0, star, uRays) - r);
        float k = cos(uPhase * 6.2831853), half_ = sqrt(max(0.0, 1.0 - vAt.y * vAt.y));
        float lit = uPhase < .5 ? inside(k * half_ - vAt.x) : inside(vAt.x + k * half_);
        if (uPhase < .002 || uPhase > .998) lit = 1.0;
        float mark = max(inside(.24 - distance(vAt, vec2(-.34, .3))), max(inside(.15 - distance(vAt, vec2(.3, .42))), max(inside(.31 - distance(vAt, vec2(.25, -.28))), inside(.1 - distance(vAt, vec2(-.4, -.38))))));
        gl_FragColor = vec4(mix(uDark, mix(uLit, uMark, mark * uMarks), lit), shape);
        #include <colorspace_fragment>
      }`,
  }));
  root.renderOrder = -5;
  return { root, phase: uniforms.uPhase, rays: uniforms.uRays, marks: uniforms.uMarks };
}
