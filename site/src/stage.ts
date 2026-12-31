import * as THREE from 'three';
import { still, small } from './motion.js';

export type Frame = { dt: number; time: number };
export type Stage = {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  width: number;
  height: number;
  onFrame(run: (frame: Frame) => void): void;
  onResize(run: (width: number, height: number) => void): void;
  /** Draws again soon. Needed only when motion is off, where nothing redraws by itself. */
  touch(): void;
};

/**
 * Sets up a 3D canvas with shadows. It draws only on request when motion is off.
 * Returns null when the browser has no WebGL. The page's CSS then shows its plain version.
 */
export function createStage(canvas: HTMLCanvasElement, camera: THREE.PerspectiveCamera): Stage | null {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  } catch {
    document.documentElement.classList.add('no-webgl');
    return null;
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const frames: ((frame: Frame) => void)[] = [];
  const resizes: ((width: number, height: number) => void)[] = [];
  const scene = new THREE.Scene();
  const stage: Stage = {
    renderer, scene, width: 1, height: 1,
    onFrame: run => void frames.push(run),
    onResize: run => { resizes.push(run); run(stage.width, stage.height); },
    touch: () => { if (still && !queued) { queued = true; requestAnimationFrame(tick); } },
  };

  let queued = false;
  let last = performance.now();
  let time = 0;
  function tick(now: number) {
    queued = false;
    // A long pause, such as a hidden tab, must not make the scene jump.
    const dt = still ? 1 : Math.min((now - last) / 1000, 0.05);
    last = now;
    time += still ? 0 : dt;
    for (const run of frames) run({ dt, time });
    renderer.render(scene, camera);
    if (!still) { queued = true; requestAnimationFrame(tick); }
  }
  const wake = () => { if (!queued) { queued = true; last = performance.now(); requestAnimationFrame(tick); } };

  function resize() {
    stage.width = canvas.clientWidth || 1;
    stage.height = canvas.clientHeight || 1;
    renderer.setSize(stage.width, stage.height, false);
    camera.aspect = stage.width / stage.height;
    camera.updateProjectionMatrix();
    for (const run of resizes) run(stage.width, stage.height);
    wake();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();
  return stage;
}

/** A texture drawn with ordinary canvas calls. */
export function drawn(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void, renderer: THREE.WebGLRenderer) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return texture;
}
