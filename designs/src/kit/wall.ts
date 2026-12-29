import { BloomEffect, EffectComposer, EffectPass, NoiseEffect, BlendFunction, RenderPass, ToneMappingEffect, ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { clamp, ease, small, still, touch } from './motion.js';
import { createStage, drawn, pointer } from './stage.js';

export type Said = { name: string; text: string; gold: number };
type Tile = { x: number; y: number; w: number; h: number; said: number; gold: number; tint: number; out: number };
type Slot = { element: HTMLElement; said: Said; drop: number; falling: boolean; box: { x: number; y: number; w: number; h: number } };

/** How many screen pixels one unit of the wall covers. Tiles are one row, or just under a unit, tall. */
const UNIT = small ? 66 : 92;
const ROW = .94, GAP = .05, CELL = 160;
const TINTS = ['#74224a', '#5f1d4c', '#822b46', '#4f1d50', '#6b2356'].map(tint => new THREE.Color(tint));

/** The same tile shape for everything: its corners keep their size however wide or tall the tile is. */
const shape = new RoundedBoxGeometry(1, .5, .5, 3, .07);
const STRETCH = 'transformed.xy += sign(position.xy) * (aSize - vec2(1.0, .5)) * .5;';

function tileMaterial(relief: THREE.Texture, uniforms: Record<string, THREE.IUniform>) {
  const material = new THREE.MeshStandardMaterial({ bumpMap: relief, bumpScale: 5, roughness: .82 });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aCell; attribute vec2 aSize; attribute vec4 aLook; varying vec3 vSpot; varying vec4 vLook;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${STRETCH}
        // Words go on the front only. The sides read a blank corner of the picture.
        vec2 face = transformed.xy / aSize + .5;
        vBumpMapUv = normal.z > .9 ? aCell.xy + face * aCell.zw : vec2(.0005);
        vLook = aLook;
        vSpot = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        uniform vec3 uLamp; uniform float uReach; varying vec3 vSpot; varying vec4 vLook; float gReveal;
        vec2 hash2(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
        // Splits the surface into small uneven pieces, like gold leaf mosaic, and gives each its own lean.
        vec3 flake(vec2 p) {
          vec2 cell = floor(p), at = fract(p); float best = 9.0, next = 9.0; vec2 id = cell;
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
            vec2 step2 = vec2(float(x), float(y)); vec2 gap = step2 + .18 + hash2(cell + step2) * .64 - at; float d = max(abs(gap.x), abs(gap.y));
            if (d < best) { next = best; best = d; id = cell + step2; } else next = min(next, d);
          }
          return vec3(hash2(id + 7.3) - .5, next - best);
        }`)
      .replace('#include <color_fragment>', /* glsl */ `
        float letter = smoothstep(.55, .8, texture2D(bumpMap, vBumpMapUv).r);
        vec3 leaf = flake(vSpot.xy * 8.5);
        // The riskier the post, the more of its pieces are gold. A hung tile (2 or more) keeps some shine in the dark.
        float hung = step(1.5, vLook.w);
        gReveal = max(1.0 - smoothstep(uReach * .45, uReach, distance(vSpot.xy, uLamp.xy)), hung * .6);
        float share = vLook.w - hung * 2.0;
        float seen = gReveal;
        gReveal *= step(fract((leaf.x + leaf.y) * 7.31), share);
        // Where only some pieces are gold, they keep clear of the words. A blurred look at the carving finds what is near them.
        if (share < .95) gReveal *= 1.0 - smoothstep(.47, .54, texture2D(bumpMap, vBumpMapUv, 4.5).r);
        vec3 clay = mix(vLook.rgb, mix(vLook.rgb * 2.7, vec3(.9, .5, .36), step(.01, share) * seen), letter);
        vec3 gold = mix(vec3(1.0, .56, .13), vec3(1.0, .72, .3), leaf.x + .5) * mix(.35, 1.0, smoothstep(.02, .12, leaf.z));
        diffuseColor.rgb = mix(clay, mix(gold, vec3(.1, .012, .05), letter), gReveal);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .46 + letter * .5, gReveal);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = gReveal * (1.0 - letter) * .62;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + vec3(leaf.xy * .55, 0.0) * gReveal * (1.0 - letter));');
  };
  return material;
}
const shadowMaterial = () => {
  const material = new THREE.MeshDistanceMaterial();
  material.onBeforeCompile = shader => { shader.vertexShader = `attribute vec2 aSize;\n${shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n${STRETCH}`)}`; };
  return material;
};

function createTiles(relief: THREE.Texture, room: number, uniforms: Record<string, THREE.IUniform>) {
  const geometry = shape.clone();
  const cell = new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4), size = new THREE.InstancedBufferAttribute(new Float32Array(room * 2), 2), look = new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4);
  geometry.setAttribute('aCell', cell).setAttribute('aSize', size).setAttribute('aLook', look);
  const mesh = new THREE.InstancedMesh(geometry, tileMaterial(relief, uniforms), room);
  mesh.customDistanceMaterial = shadowMaterial();
  mesh.castShadow = mesh.receiveShadow = !small;
  mesh.frustumCulled = false;
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), at = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  let count = 0;
  return {
    mesh,
    start() { count = 0; },
    put(x: number, y: number, z: number, w: number, h: number, uv: [number, number, number, number], tint: THREE.Color, gold: number, spin?: THREE.Euler) {
      if (count >= room) return;
      mesh.setMatrixAt(count, matrix.compose(at.set(x, y, z), spin ? turn.setFromEuler(spin) : turn.identity(), one));
      cell.setXYZW(count, ...uv); size.setXY(count, w, h); look.setXYZW(count++, tint.r, tint.g, tint.b, gold);
    },
    done() { mesh.count = count; mesh.instanceMatrix.needsUpdate = cell.needsUpdate = size.needsUpdate = look.needsUpdate = true; },
  };
}

/**
 * A wall of carved posts that scrolls with the page. Elements marked [data-niche] are left open, and [data-slot]s hold one tile each.
 * `lamp` is where the light is on screen. Under it, anything Herald would flag turns to gold.
 */
export function createWall(canvas: HTMLCanvasElement, page: HTMLElement, posts: Said[], font: string, lamp: { x: number; y: number }) {
  const camera = new THREE.PerspectiveCamera(26, 1, .1, 200);
  const stage = createStage(canvas, camera, { alpha: false, antialias: false, shadows: !small, density: small ? 1.5 : 1.75 });
  if (!stage) return null;
  const { scene, renderer } = stage;
  const spare = touch ? 140 : 0;
  if (spare) canvas.style.height = `calc(100lvh + ${spare * 2}px)`;
  scene.background = new THREE.Color('#1c0717');

  // Every post is carved once into one large picture, where lighter means higher.
  const wide = 1024, across = 2, cells = Math.ceil(posts.length / across);
  const widths: number[] = [];
  const relief = drawn(wide * across, cells * CELL, ctx => {
    ctx.fillStyle = '#707070'; ctx.fillRect(0, 0, wide * across, cells * CELL);
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'alphabetic';
    posts.forEach(({ name, text }, i) => {
      const x = (i % across) * wide + 34, y = Math.floor(i / across) * CELL;
      ctx.font = `700 34px ${font}`; ctx.fillText(name, x, y + 62);
      ctx.font = `500 42px ${font}`; ctx.fillText(text, x, y + 116, wide - 60);
      widths.push((Math.min(ctx.measureText(text).width, wide - 60) + 68) / CELL * (ROW - GAP));
    });
  }, renderer);
  relief.colorSpace = THREE.NoColorSpace;

  const uniforms = { uLamp: { value: new THREE.Vector3() }, uReach: { value: small ? 3 : 4.3 } };
  const tiles = createTiles(relief, 320, uniforms);
  const SLOT = { w: 1024, h: 640 };
  const elements = [...page.querySelectorAll<HTMLElement>('.slot')];
  const slotPicture = document.createElement('canvas');
  slotPicture.width = SLOT.w * 2; slotPicture.height = SLOT.h * Math.ceil(elements.length / 2);
  const slotRelief = new THREE.CanvasTexture(slotPicture);
  slotRelief.anisotropy = 4;
  const hung = createTiles(slotRelief, elements.length, uniforms);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: '#3a1230', roughness: .95 }));
  back.position.z = -.42;
  back.receiveShadow = !small;
  scene.add(tiles.mesh, hung.mesh, back);

  // One lantern, a little moonlight, and later the morning.
  const lantern = new THREE.PointLight('#ffbb91', 15, 22, 1.25);
  if (!small) { lantern.castShadow = true; lantern.shadow.mapSize.set(1024, 1024); lantern.shadow.radius = 5; lantern.shadow.bias = -.004; lantern.shadow.normalBias = .03; }
  const flame = new THREE.Mesh(new THREE.SphereGeometry(.085, 20, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3.6, 2.2) }));
  const night = new THREE.HemisphereLight('#b79bff', '#ff8f9c', 1.15);
  const morning = new THREE.DirectionalLight('#ffb08a', 0);
  scene.add(lantern, flame, night, morning, morning.target);

  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: small ? 0 : 4 });
  composer.addPass(new RenderPass(scene, camera));
  const grain = new NoiseEffect({ blendFunction: BlendFunction.SOFT_LIGHT, premultiply: false });
  grain.blendMode.opacity.value = .22;
  composer.addPass(new EffectPass(camera, new BloomEffect({ mipmapBlur: true, luminanceThreshold: .9, luminanceSmoothing: .25, intensity: .6, radius: .7 }), new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL }), grain));
  stage.render = () => composer.render();
  stage.onResize((width, height) => composer.setSize(width, height, false));

  // Laying the wall: each row fills whatever space the niches leave open.
  let wall: Tile[] = [];
  let hold: { left: number; right: number; top: number; bottom: number }[] = [];
  const slots: Slot[] = elements.map(element => ({ element, said: { name: '', text: '', gold: 0 }, drop: 0, falling: false, box: { x: 0, y: 0, w: 1, h: 1 } }));
  function place(element: HTMLElement) {
    let x = 0, y = 0;
    for (let up: HTMLElement | null = element; up && up !== page; up = up.offsetParent as HTMLElement | null) { x += up.offsetLeft; y += up.offsetTop; }
    return { left: x / UNIT, top: y / UNIT, right: (x + element.offsetWidth) / UNIT, bottom: (y + element.offsetHeight) / UNIT };
  }
  function lay() {
    const width = page.clientWidth / UNIT, height = page.clientHeight / UNIT;
    hold = [...page.querySelectorAll<HTMLElement>('[data-niche]')].map(place);
    slots.forEach(slot => { const { left, right, top, bottom } = place(slot.element); slot.box = { x: (left + right) / 2, y: -(top + bottom) / 2, w: right - left, h: bottom - top }; });
    wall = [];
    let turn = small ? 21 : 0, seed = 7;
    const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let row = -2; row * ROW < height + 2; row++) {
      const top = row * ROW, bottom = top + ROW;
      let open: [number, number][] = [[-3 - random() * 2, width + 3]];
      for (const niche of hold) if (niche.top < bottom - .1 && niche.bottom > top + .1) open = open.flatMap(([a, b]): [number, number][] => [[a, Math.min(b, niche.left)], [Math.max(a, niche.right), b]]).filter(([a, b]) => b - a > .25);
      for (let [a, b] of open) while (b - a > .05) {
        const said = turn++ % posts.length;
        let w = widths[said], blank = false;
        // A gap too short for the next post gets a plain tile.
        if (b - a < w + .7) { w = b - a; blank = w < widths[said]; if (blank) turn--; }
        wall.push({ x: a + w / 2, y: -(top + ROW / 2), w: w - GAP, h: ROW - GAP, said: blank ? -1 : said, gold: blank ? 0 : posts[said].gold, tint: Math.floor(random() * TINTS.length), out: random() ** 2 * .34 });
        a += w;
      }
    }
  }

  function carve(index: number, said: Said) {
    slots[index].said = said;
    const ctx = slotPicture.getContext('2d')!;
    const ox = (index % 2) * SLOT.w, oy = Math.floor(index / 2) * SLOT.h;
    const { w, h } = slots[index].box;
    // The picture is stretched to the tile, so the drawing is squeezed the other way first.
    const tall = SLOT.w * (h / w);
    ctx.save();
    ctx.beginPath(); ctx.rect(ox, oy, SLOT.w, SLOT.h); ctx.clip();
    ctx.fillStyle = '#707070'; ctx.fillRect(ox, oy, SLOT.w, SLOT.h);
    ctx.translate(ox, oy); ctx.scale(1, SLOT.h / tall);
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'alphabetic';
    let size = 110, lines: string[] = [];
    for (; size > 24; size -= 4) {
      ctx.font = `600 ${size}px ${font}`;
      lines = [''];
      for (const word of said.text.split(/\s+/)) {
        const next = `${lines.at(-1)} ${word}`.trim();
        if (ctx.measureText(next).width > SLOT.w - 130 && lines.at(-1)) lines.push(word); else lines[lines.length - 1] = next;
      }
      if (lines.length * size * 1.08 < tall - 110 && lines.every(line => ctx.measureText(line).width < SLOT.w - 110)) break;
    }
    lines.forEach((line, i) => ctx.fillText(line, 62, tall / 2 + (i - (lines.length - 1) / 2) * size * 1.08 + size * .34));
    ctx.restore();
    slotRelief.needsUpdate = true;
    stage!.touch();
  }

  const clay = new THREE.Color('#74224a');
  const spin = new THREE.Euler();
  let top = 0, dawn = 0;
  stage.onFrame(({ dt, time }) => {
    const { width, height } = stage;
    top = clamp(scrollY - spare, 0, Math.max(0, page.clientHeight - height));
    canvas.style.transform = `translateY(${top}px)`;
    const w = width / UNIT, h = height / UNIT;
    const middle = -(top / UNIT) - h / 2;
    const far = h / 2 / Math.tan((camera.fov * Math.PI) / 360);
    // The camera leans a little with the pointer, so the wall has depth, but the niches stay behind their words.
    const lean = touch || still ? 0 : .5;
    camera.position.set(w / 2 + pointer.x * lean, middle + pointer.y * lean * .6, far);
    camera.setViewOffset(width, height, (pointer.x * lean) * UNIT, -(pointer.y * lean * .6) * UNIT, width, height);
    back.position.set(w / 2, middle, -.42);

    const x = lamp.x / UNIT, y = -(lamp.y + scrollY) / UNIT;
    const flicker = still ? 1 : 1 + Math.sin(time * 9.1) * .02 + Math.sin(time * 5.3 + 1) * .025;
    lantern.position.set(x, y, small ? 1.5 : 1.75);
    lantern.intensity = 15 * flicker;
    flame.position.copy(lantern.position);
    uniforms.uLamp.value.set(x, y, 1);
    const end = hold.at(-1);
    const goal = end ? clamp(((top + height) / UNIT - end.top) / (h * .8)) : 0;
    dawn = still ? goal : ease(dawn, goal, 4, dt);
    morning.intensity = dawn * 2.6;
    morning.position.set(w * .2, middle + h * .8, 7);
    morning.target.position.set(w * .5, middle, 0);
    night.intensity = 1.15 + dawn * 1.5;

    tiles.start();
    for (const tile of wall) {
      if (tile.y > middle + h / 2 + 1.5 || tile.y < middle - h / 2 - 1.5) continue;
      const col = Math.max(tile.said, 0) % across, line = Math.floor(Math.max(tile.said, 0) / across);
      const uv: [number, number, number, number] = tile.said < 0 ? [.0005, .0005, 0, 0] : [col / across, 1 - (line + 1) / cells, (tile.w / (ROW - GAP)) * CELL / (wide * across), 1 / cells];
      tiles.put(tile.x, tile.y, tile.out - .25, tile.w, tile.h, uv, TINTS[tile.tint], tile.gold);
    }
    tiles.done();
    hung.start();
    slots.forEach((slot, i) => {
      const { box, said } = slot;
      if (slot.falling) slot.drop += dt; else slot.drop = 0;
      const t = slot.drop;
      const rows = Math.ceil(elements.length / 2);
      spin.set(-t * t * 1.4, t * .3, t * t * .5);
      hung.put(box.x, box.y - t * t * 9, -.1 + Math.min(t, .6) * 2, box.w, box.h, [(i % 2) / 2, 1 - (Math.floor(i / 2) + 1) / rows, .5, 1 / rows], clay, said.gold ? 2 + said.gold : 0, spin);
    });
    hung.done();
  });

  lay();
  let seen = '';
  new ResizeObserver(() => {
    const now = `${page.clientWidth} ${page.clientHeight}`;
    if (now === seen) return;
    seen = now;
    lay();
    slots.forEach((slot, i) => { if (slot.said.text) carve(i, slot.said); });
  }).observe(page);
  if (still) for (const event of ['scroll', 'pointermove']) addEventListener(event, stage.touch, { passive: true });

  return {
    /** Puts words on the tile in a slot. */
    hang(element: HTMLElement, said: Said) { const index = elements.indexOf(element); if (index >= 0) carve(index, said); },
    fall(element: HTMLElement, falls: boolean) { const slot = slots[elements.indexOf(element)]; if (slot) { slot.falling = falls; stage.touch(); } },
    /** The flagged tile under a point on screen, if any, with its place on the page. */
    under(px: number, py: number) {
      const x = px / UNIT, y = -(py + scrollY) / UNIT;
      const tile = wall.find(({ x: a, y: b, w, h, gold }) => gold && Math.abs(x - a) < w / 2 + .1 && Math.abs(y - b) < h / 2 + .1);
      if (!tile) return null;
      const bottom = -tile.y + tile.h / 2;
      // Its label goes above when there is a niche right below, so that it never covers words.
      const above = hold.some(niche => niche.top > bottom - .2 && niche.top < bottom + 1.2 && niche.left < tile.x + tile.w / 2 && niche.right > tile.x - tile.w / 2);
      return { said: posts[tile.said], left: (tile.x - tile.w / 2) * UNIT, y: (above ? bottom - tile.h : bottom) * UNIT, above };
    },
    /** The middle of the flagged tile or slot nearest a point on screen. */
    nearest(px: number, py: number) {
      const x = px / UNIT, y = -(py + scrollY) / UNIT;
      const spots = [...wall.filter(tile => tile.gold && tile.x > 1 && tile.x < page.clientWidth / UNIT - 1), ...slots.map(slot => slot.box)];
      const seen = spots.filter(spot => Math.abs(spot.y - y) < innerHeight / UNIT * .6);
      const best = (seen.length ? seen : spots).reduce((a, b) => (Math.hypot(b.x - x, b.y - y) < Math.hypot(a.x - x, a.y - y) ? b : a));
      return { x: best.x * UNIT, y: -best.y * UNIT - scrollY };
    },
    touch: stage.touch,
  };
}
