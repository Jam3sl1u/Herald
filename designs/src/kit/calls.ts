import * as THREE from 'three';
import type { createAngel } from './angel.js';
import { still } from './motion.js';

type Angel = ReturnType<typeof createAngel>;

/** What a trumpet sounds like, cut from paper: three arcs that leave the bell and turn the color of the sky. */
export function createCalls(scene: THREE.Scene, first: Angel) {
  const arc = new THREE.RingGeometry(.965, 1.035, 40, 1, Math.PI - .55, 1.1);
  const calls = Array.from({ length: 12 }, () => {
    const mesh = new THREE.Mesh(arc, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, from: first, age: 9, wait: 0 };
  });
  const bright = new THREE.Color('#ffe66e'), haze = new THREE.Color('#5670cf'), night = new THREE.Color('#0b1b52');
  const mouth = new THREE.Vector3(), aim = new THREE.Vector3();
  return {
    sound(from: Angel, after = 0) {
      if (!still) calls.filter(call => call.age > 1.6).slice(0, 3).forEach((call, i) => Object.assign(call, { from, age: 0, wait: after + i * .2 }));
    },
    /** Ends every call at once. */
    hush() { for (const call of calls) Object.assign(call, { age: 9, wait: 0 }); },
    update(dt: number) {
      for (const call of calls) {
        if (call.wait > 0) { call.wait -= dt; call.mesh.visible = false; continue; }
        call.age += dt;
        const life = call.age / 1.5;
        call.mesh.visible = life < 1 && call.from.root.visible;
        if (!call.mesh.visible) continue;
        call.from.bell.getWorldPosition(mouth);
        call.from.bell.localToWorld(aim.set(-1, 0, 0)).sub(mouth).normalize();
        const scale = call.from.root.scale.x, out = 1 - (1 - life) ** 2, wide = scale * (.45 + out * 1.5);
        call.mesh.rotation.z = Math.atan2(aim.y, aim.x) - Math.PI;
        call.mesh.scale.setScalar(wide);
        call.mesh.position.copy(mouth).addScaledVector(aim, scale * (.52 + out * 1.5) - wide * .82).setZ(-1);
        if (life < .5) call.mesh.material.color.copy(bright).lerp(haze, life * 2); else call.mesh.material.color.copy(haze).lerp(night, life * 2 - 1);
      }
    },
  };
}
