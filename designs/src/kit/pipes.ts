import * as THREE from 'three';

type Dot = [number, number, number];
export type Pipe = { path: THREE.CurvePath<THREE.Vector3>; length: number; group: THREE.Group };

/** Glass that is clear in the middle and bright at its edges. */
export const glass = (tint: string, strength = .8) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, uniforms: { uTint: { value: new THREE.Color(tint).convertLinearToSRGB() }, uStrength: { value: strength } },
  vertexShader: 'varying vec3 vN, vV; void main() { vec4 at = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-at.xyz); gl_Position = projectionMatrix * at; }',
  fragmentShader: /* glsl */ `
    uniform vec3 uTint; uniform float uStrength; varying vec3 vN, vV;
    void main() {
      float edge = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.7);
      // One long highlight down the lit side.
      float shine = smoothstep(.93, .985, dot(normalize(vN), normalize(vec3(-.55, .3, .78))));
      gl_FragColor = vec4(uTint, clamp(.07 + edge * .62 + shine * .8, 0.0, 1.0) * uStrength);
    }`,
});

/** Lays a pipe through the given points: glass where it is straight, solid where it bends, with a collar at every joint. */
export function layPipe(dots: Dot[], { radius, bend, solid, clear, gap = 3.4 }: { radius: number; bend: number; solid: THREE.Material; clear: THREE.Material; gap?: number }): Pipe {
  const points = dots.map(dot => new THREE.Vector3(...dot));
  const path = new THREE.CurvePath<THREE.Vector3>();
  const group = new THREE.Group();
  const up = new THREE.Vector3(0, 1, 0);

  const collar = (at: THREE.Vector3, along: THREE.Vector3, long = .34) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.22, radius * 1.22, long, 36), solid);
    mesh.position.copy(at);
    mesh.quaternion.setFromUnitVectors(up, along);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  };
  const straight = (from: THREE.Vector3, to: THREE.Vector3) => {
    const along = to.clone().sub(from);
    const long = along.length();
    if (long < .01) return;
    along.normalize();
    path.add(new THREE.LineCurve3(from.clone(), to.clone()));
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, long, 36, 1, true), clear);
    mesh.position.copy(from).lerp(to, .5);
    mesh.quaternion.setFromUnitVectors(up, along);
    group.add(mesh);
    const count = Math.max(1, Math.round(long / gap));
    for (let i = 0; i <= count; i++) collar(from.clone().lerp(to, i / count), along, i && i < count ? .16 : .34);
  };

  let from = points[0];
  for (let i = 1; i < points.length; i++) {
    const corner = points[i];
    const next = points[i + 1];
    if (!next) { straight(from, corner); break; }
    const into = corner.clone().sub(points[i - 1]).normalize();
    const out = next.clone().sub(corner).normalize();
    const start = corner.clone().addScaledVector(into, -bend);
    const end = corner.clone().addScaledVector(out, bend);
    straight(from, start);
    const curve = new THREE.CubicBezierCurve3(start, start.clone().addScaledVector(into, bend * .5523), end.clone().addScaledVector(out, -bend * .5523), end);
    path.add(curve);
    const elbow = new THREE.Mesh(new THREE.TubeGeometry(curve, 22, radius * 1.1, 32), solid);
    elbow.castShadow = elbow.receiveShadow = true;
    group.add(elbow);
    from = end;
  }
  return { path, length: path.getLength(), group };
}

/** A carrier for one post, with a band at each end. */
export function createCapsule(radius: number, body: string, band: string) {
  const group = new THREE.Group();
  const long = radius * 1.9;
  const shell = new THREE.Mesh(new THREE.CapsuleGeometry(radius * .7, long, 10, 24), new THREE.MeshStandardMaterial({ color: body, roughness: .3 }));
  const bands = [-1, 1].map(side => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius * .84, radius * .84, radius * .42, 28), new THREE.MeshStandardMaterial({ color: band, roughness: .6 }));
    mesh.position.y = side * long * .42;
    return mesh;
  });
  group.add(shell, ...bands);
  group.traverse(part => { part.castShadow = true; });
  return group;
}

const Y = new THREE.Vector3(0, 1, 0);
/** Puts an object `far` units along a pipe, pointing the way it travels. */
export function ride(object: THREE.Object3D, pipe: Pipe, far: number) {
  const t = THREE.MathUtils.clamp(far / pipe.length, 0, 1);
  pipe.path.getPoint(t, object.position);
  const a = pipe.path.getPoint(Math.max(0, t - .006)), b = pipe.path.getPoint(Math.min(1, t + .006));
  if (b.distanceToSquared(a) > 1e-8) object.quaternion.setFromUnitVectors(Y, b.sub(a).normalize());
}
