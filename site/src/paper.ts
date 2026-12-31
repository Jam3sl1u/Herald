import * as THREE from 'three';

/** Colors from the darkest fold to the brightest. */
export type Tones = [string, string, string, string];
export const TONES = {
  yellow: ['#5a3a1c', '#e08a0c', '#ffce1b', '#ffe66e'],
  pale: ['#23367f', '#7d90d8', '#e9e7e4', '#fffbe6'],
  navy: ['#081444', '#14296f', '#2747a6', '#5b7fe0'],
  night: ['#060f35', '#0b1b52', '#12276b', '#1d3a8c'],
} satisfies Record<string, Tones>;

/** The clock that every swaying sheet follows. */
export const breeze = { value: 0 };
/** How far up the canvas daylight has come. */
export const line = { value: 0 };

/**
 * Colored paper. Light picks one of four tones, so a fold in yellow paper turns amber and never a muddy green.
 * With `day`, the paper has a second set of tones. They show below `line`, a height on the canvas in device pixels.
 * With `back`, the other side of the sheet has its own tones. With `ink`, a map's printing fades as the value goes from 1 to 0.
 * With `sway`, the sheet moves in the air by how far along it each point is, which the geometry gives as `along`.
 */
export function paper(tones: Tones, options: { flat?: boolean; sway?: number; day?: Tones; back?: Tones; map?: THREE.Texture; ink?: { value: number } } = {}) {
  const material = new THREE.MeshLambertMaterial({ color: '#fff', side: THREE.DoubleSide, flatShading: options.flat ?? true, map: options.map ?? null });
  const colors = (from: Tones) => ({ value: from.map(tone => new THREE.Color(tone)) });
  const ramp = colors(tones), day = colors(options.day ?? tones), back = colors(options.back ?? tones), ink = options.ink ?? { value: 1 };
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { uTones: ramp, uDay: day, uBack: back, uInk: ink, uLine: line });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uTones[4];\nuniform vec3 uDay[4];\nuniform vec3 uBack[4];\nuniform float uLine;\nuniform float uInk;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = gl_FrontFacing ? mix(vec3(1.0), diffuseColor.rgb, uInk) : vec3(1.0);')
      .replace('#include <opaque_fragment>', `
        float lit = clamp(dot(outgoingLight, vec3(.3333)), 0.0, 1.0);
        float day = step(gl_FragCoord.y, uLine);
        vec3 fold = mix(uTones[0], uDay[0], day), shade = mix(uTones[1], uDay[1], day), sheet = mix(uTones[2], uDay[2], day), glint = mix(uTones[3], uDay[3], day);
        if (!gl_FrontFacing) { fold = mix(uBack[0], fold, day); shade = mix(uBack[1], shade, day); sheet = mix(uBack[2], sheet, day); glint = mix(uBack[3], glint, day); }
        outgoingLight = mix(mix(mix(fold, shade, smoothstep(.02, .3, lit)), sheet, smoothstep(.26, .62, lit)), glint, smoothstep(.66, 1.0, lit));
        #include <opaque_fragment>`);
    if (options.sway) {
      shader.uniforms.uBreeze = breeze;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float along;\nuniform float uBreeze;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float reach = along * along * ${options.sway.toFixed(3)};
          transformed.y += sin(uBreeze * 1.7 - along * 4.2) * reach;
          transformed.z += cos(uBreeze * 1.2 - along * 3.4) * reach * .8;`);
    }
  };
  material.customProgramCacheKey = () => `paper-${options.sway ?? 0}`;
  return material;
}

/** A pleated tube along a path: a robe or a sleeve. `width` and `fold` are given how far along the path they are, and `hem` is how deep its last edge is cut into points. */
export function pleated(path: THREE.Curve<THREE.Vector3>, pleats: number, steps: number, width: (t: number) => number, fold: (t: number) => number, squash = .8, hem = 0) {
  const place: number[] = [], along: number[] = [], index: number[] = [];
  const around = pleats * 2;
  const side = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const at = path.getPointAt(t), ahead = path.getTangentAt(t);
    const up = new THREE.Vector3().crossVectors(side, ahead).normalize();
    for (let j = 0; j < around; j++) {
      const angle = (j / around) * Math.PI * 2;
      const r = width(t) * (1 + (j % 2 ? -1 : 1) * fold(t));
      const point = at.clone().addScaledVector(up, Math.cos(angle) * r).addScaledVector(side, Math.sin(angle) * r * squash)
        .addScaledVector(ahead, (j % 2 ? -hem : hem) * Math.pow(t, 9));
      place.push(point.x, point.y, point.z);
      along.push(t);
      if (i < steps) {
        const a = i * around + j, b = i * around + ((j + 1) % around);
        index.push(a, b, a + around, b, b + around, a + around);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(place, 3));
  geometry.setAttribute('along', new THREE.Float32BufferAttribute(along, 1));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** A round paper fan, folded in and out from its middle. */
export function fan(radius: number, pleats: number, depth: number) {
  const place: number[] = [];
  const rim = (i: number) => { const a = (i / (pleats * 2)) * Math.PI * 2; return [Math.cos(a) * radius, Math.sin(a) * radius, i % 2 ? depth : -depth]; };
  for (let i = 0; i < pleats * 2; i++) place.push(0, 0, 0, ...rim(i), ...rim(i + 1));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(place, 3));
  geometry.computeVertexNormals();
  return geometry;
}
