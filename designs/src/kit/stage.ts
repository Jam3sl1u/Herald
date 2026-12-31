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
  render: () => void;
};

/**
 * Sets up a 3D canvas that stops drawing when it is off screen, and draws only on request when motion is off.
 * Returns null when the browser has no WebGL. The page's CSS then shows its plain version.
 */
export function createStage(canvas: HTMLCanvasElement, camera: THREE.Camera, options: { alpha?: boolean; antialias?: boolean; shadows?: boolean; density?: number } = {}): Stage | null {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: options.alpha ?? true, antialias: options.antialias ?? true, powerPreference: 'high-performance' });
  } catch {
    document.documentElement.classList.add('no-webgl');
    return null;
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, options.density ?? (small ? 1.5 : 2)));
  if (options.shadows) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
  }

  const frames: ((frame: Frame) => void)[] = [];
  const resizes: ((width: number, height: number) => void)[] = [];
  const scene = new THREE.Scene();
  const stage: Stage = {
    renderer, scene, width: 1, height: 1,
    onFrame: run => void frames.push(run),
    onResize: run => { resizes.push(run); run(stage.width, stage.height); },
    touch: () => { if (still && !queued) { queued = true; requestAnimationFrame(tick); } },
    render: () => renderer.render(scene, camera),
  };

  let queued = false;
  let visible = true;
  let last = performance.now();
  let time = 0;
  function tick(now: number) {
    queued = false;
    // A long pause, such as a hidden tab, must not make the scene jump.
    const dt = still ? 1 : Math.min((now - last) / 1000, 0.05);
    last = now;
    time += still ? 0 : dt;
    for (const run of frames) run({ dt, time });
    stage.render();
    if (!still && visible) { queued = true; requestAnimationFrame(tick); }
  }
  const wake = () => { if (!queued) { queued = true; last = performance.now(); requestAnimationFrame(tick); } };

  function resize() {
    stage.width = canvas.clientWidth || 1;
    stage.height = canvas.clientHeight || 1;
    renderer.setSize(stage.width, stage.height, false);
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.aspect = stage.width / stage.height;
      camera.updateProjectionMatrix();
    }
    for (const run of resizes) run(stage.width, stage.height);
    wake();
  }
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible) wake(); }).observe(canvas);
  resize();
  return stage;
}

/** Where the pointer is, from -1 to 1 on each axis, with up positive. */
export const pointer = { x: 0, y: 0, px: innerWidth / 2, py: innerHeight / 2, moved: false };
addEventListener('pointermove', event => {
  pointer.x = (event.clientX / innerWidth) * 2 - 1;
  pointer.y = 1 - (event.clientY / innerHeight) * 2;
  pointer.px = event.clientX;
  pointer.py = event.clientY;
  pointer.moved = true;
}, { passive: true });

/** A texture drawn with ordinary canvas calls. */
export function drawn(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void, renderer?: THREE.WebGLRenderer) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  if (renderer) texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return texture;
}
