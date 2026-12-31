import * as THREE from 'three';
import type { Level } from '../rules/score.js';
import { fieldOf, SIGNS, type Bearing } from './arms.js';
import type { RuleName } from '../rules/rules.js';
import { createStage, drawn } from './stage.js';

/** Inks by number. Each has a color, and the line pattern that has stood for it in print since the 1600s. */
export const INKS = ['#ffffff', '#f4b71e', '#ef7a16', '#c81e3c', '#0d7a55', '#2743c9', '#1b1838'];
const ID = { white: 0, gold: 1, orange: 2, red: 3, green: 4, blue: 5, black: 6 };
const FIELD: Record<Level | 'none', [number, number, number]> = { none: [ID.white, ID.white, ID.black], low: [ID.gold, ID.white, ID.green], medium: [ID.orange, ID.blue, ID.white], high: [ID.red, ID.gold, ID.white] };

export type Lamp = { x: number; y: number; reach: number };

/** Draws arms where every area is a number, not a color. The red channel holds the number, the green one the outlines. */
function paint(ctx: CanvasRenderingContext2D, w: number, h: number, bearing: Bearing | { sign: RuleName; inks: [number, number] }, lines: boolean) {
  const ink = (id: number) => `rgb(${id * 32 + 16},0,0)`;
  ctx.fillStyle = lines ? '#000' : ink(7);
  ctx.fillRect(0, 0, w, h);
  const shield = new Path2D(`M${w * .06} ${h * .04}H${w * .94}V${h * .5}C${w * .94} ${h * .76} ${w * .7} ${h * .9} ${w * .5} ${h * .97}C${w * .3} ${h * .9} ${w * .06} ${h * .76} ${w * .06} ${h * .5}Z`);
  const thick = w * .011;
  const area = (path: Path2D, id: number) => { if (lines) { ctx.strokeStyle = '#0f0'; ctx.lineWidth = thick; ctx.stroke(path); } else { ctx.fillStyle = ink(id); ctx.fill(path, 'evenodd'); } };
  const mark = (rule: RuleName, x: number, y: number, size: number, id: number) => {
    const { cut, line, width = 10 } = SIGNS[rule];
    ctx.save();
    ctx.translate(x - size / 2, y - size / 2); ctx.scale(size / 100, size / 100);
    ctx.lineJoin = 'round';
    const edge = (thick * 100) / size;
    // An outline is the shape drawn a little larger, with its inside taken out again.
    if (lines) {
      ctx.strokeStyle = ctx.fillStyle = '#0f0';
      if (cut) { ctx.lineWidth = edge * 1.6; ctx.stroke(new Path2D(cut)); }
      if (line) { ctx.lineWidth = width + edge * 1.6; ctx.stroke(new Path2D(line)); }
      ctx.strokeStyle = ctx.fillStyle = '#000';
      if (line) { ctx.lineWidth = width; ctx.stroke(new Path2D(line)); }
      if (cut) ctx.fill(new Path2D(cut), 'evenodd');
    } else {
      ctx.strokeStyle = ctx.fillStyle = ink(id);
      if (cut) ctx.fill(new Path2D(cut), 'evenodd');
      ctx.lineWidth = width;
      if (line) ctx.stroke(new Path2D(line));
    }
    ctx.restore();
  };

  area(shield, 'sign' in bearing ? bearing.inks[0] : FIELD[bearing.level][0]);
  ctx.save();
  ctx.clip(shield);
  if ('sign' in bearing) mark(bearing.sign, w / 2, h * .46, w * .56, bearing.inks[1]);
  else if (bearing.level !== 'none') {
    const [, second, charge] = FIELD[bearing.level];
    const cut = (...points: [number, number][]) => { const path = new Path2D(); points.forEach(([x, y], i) => (i ? path.lineTo(x * w, y * h) : path.moveTo(x * w, y * h))); path.closePath(); area(path, second); };
    switch (fieldOf(bearing.text)) {
      case 'pale': cut([.5, -.1], [1.1, -.1], [1.1, 1.1], [.5, 1.1]); break;
      case 'bend': cut([0, 0], [1.1, 1.1], [-.1, 1.1], [-.1, 0]); break;
      case 'chevron': cut([-.1, 1.1], [-.1, .8], [.5, .34], [1.1, .8], [1.1, 1.1]); break;
      case 'quarterly': cut([.5, -.1], [1.1, -.1], [1.1, .48], [.5, .48]); cut([-.1, .48], [.5, .48], [.5, 1.1], [-.1, 1.1]); break;
      case 'fess': cut([-.1, .48], [1.1, .48], [1.1, 1.1], [-.1, 1.1]); break;
      case 'saltire': cut([-.05, -.05], [.5, .47], [-.05, 1]); cut([1.05, -.05], [.5, .47], [1.05, 1]); break;
    }
    const rules = bearing.reasons.slice(0, 5).map(reason => reason.rule);
    const spots: Record<number, [number, number, number][]> = {
      1: [[.5, .45, .54]], 2: [[.5, .26, .32], [.5, .66, .32]], 3: [[.29, .27, .33], [.71, .27, .33], [.5, .68, .33]],
      4: [[.29, .27, .3], [.71, .27, .3], [.31, .62, .26], [.69, .62, .26]], 5: [[.26, .2, .24], [.74, .2, .24], [.5, .44, .26], [.31, .67, .2], [.69, .67, .2]],
    };
    spots[rules.length]?.forEach(([x, y, size], i) => mark(rules[i], x * w, y * h, size * w, charge));
  }
  ctx.restore();
  if (lines) { ctx.strokeStyle = '#0f0'; ctx.lineWidth = thick * 2.2; ctx.stroke(shield); }
}

/** A plate of arms engraved in one ink. Where the lamp falls, the line patterns turn into the colors they stand for. */
export function createPlate(canvas: HTMLCanvasElement, lamp: Lamp, options: { ink: string; paper: string; pitch?: number; fit?: [number, number, number] }) {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const stage = createStage(canvas, camera);
  if (!stage) return null;
  const [scale, shiftX, shiftY] = options.fit ?? [1, 0, 0];
  const raw = (value: string) => new THREE.Color(value).convertLinearToSRGB();
  const uniforms = {
    uIds: { value: null as THREE.Texture | null }, uLines: { value: null as THREE.Texture | null }, uSize: { value: new THREE.Vector2(1, 1) }, uPixel: { value: 1 }, uTime: { value: 0 }, uPrint: { value: 1 },
    uLamp: { value: new THREE.Vector2(-999, -999) }, uReach: { value: lamp.reach }, uInk: { value: raw(options.ink) }, uPitch: { value: options.pitch ?? 7 },
    uInks: { value: INKS.map(raw) }, uFit: { value: new THREE.Vector3(scale, shiftX, shiftY) },
  };
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    transparent: true, depthTest: false, uniforms,
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D uIds, uLines; uniform vec2 uSize, uLamp; uniform vec3 uInk, uFit; uniform vec3 uInks[7]; uniform float uPixel, uReach, uPitch, uTime, uPrint;
      float rule(float at, float wide) { float d = abs(fract(at) - .5) * 2.0; float soft = fwidth(at) * 1.6; return smoothstep(1.0 - wide - soft, 1.0 - wide + soft, d); }
      void main() {
        vec2 px = gl_FragCoord.xy / uPixel;
        px.y = uSize.y - px.y;
        // The shield keeps its shape (4 wide, 5 high) in any box.
        float unit = min(uSize.x / 4.0, uSize.y / 5.0) * uFit.x;
        vec2 uv = (px - uSize * .5 - vec2(uFit.y, uFit.z) * uSize) / (unit * vec2(4.0, 5.0)) + .5;
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) discard;
        uv.y = 1.0 - uv.y;
        int id = int(floor(texture2D(uIds, uv).r * 255.0 / 32.0));
        float outline = smoothstep(.3, .7, texture2D(uLines, uv).g);
        // The burin follows a gentle swell, so flat areas look domed, as on banknotes.
        vec2 bow = px + vec2(sin(px.y * .021 + uTime * .3), cos(px.x * .019 - uTime * .25)) * 4.5;
        vec2 at = bow / uPitch;
        float relief = .30 + .26 * (uv.x - uv.y + .35) + .13 * sin(uv.x * 7.0 + uv.y * 4.0 + uTime * .2);
        float line = 0.0;
        if (id == 1) { vec2 cell = fract(at * .8) - .5; float soft = fwidth(at.x); line = 1.0 - smoothstep(relief * .62 - soft, relief * .62 + soft, length(cell)); }
        else if (id == 2) line = max(rule((at.x + at.y) * .7071, relief * .8), 0.0);
        else if (id == 3) line = rule(at.x, relief);
        else if (id == 4) line = rule((at.x - at.y) * .7071, relief);
        else if (id == 5) line = rule(at.y, relief);
        else if (id == 6) line = max(rule(at.x, relief + .2), rule(at.y, relief + .2));
        float light = 1.0 - smoothstep(.93, 1.0, distance(px, uLamp) / uReach);
        // Printed from the top down when a new plate comes in.
        float printed = smoothstep(0.0, .04, uv.y - 1.0 + uPrint * 1.05);
        if (id == 7) { gl_FragColor = vec4(uInk, outline * printed); }
        else {
          vec3 color = id == 0 ? uInks[0] : id == 1 ? uInks[1] : id == 2 ? uInks[2] : id == 3 ? uInks[3] : id == 4 ? uInks[4] : id == 5 ? uInks[5] : uInks[6];
          vec4 engraved = vec4(uInk, max(line, outline) * printed);
          vec4 lit = vec4(mix(color, uInks[6], outline), printed);
          gl_FragColor = mix(engraved, lit, light);
        }
      }`,
  }));
  sheet.frustumCulled = false;
  stage.scene.add(sheet);
  stage.onResize((width, height) => { uniforms.uSize.value.set(width, height); uniforms.uPixel.value = stage.renderer.getPixelRatio(); });
  stage.onFrame(({ dt, time }) => {
    const box = canvas.getBoundingClientRect();
    uniforms.uLamp.value.set(lamp.x - box.left, lamp.y - box.top);
    uniforms.uReach.value = lamp.reach;
    uniforms.uTime.value = time;
    uniforms.uPrint.value = Math.min(1, uniforms.uPrint.value + dt * 1.5);
  });

  function set(bearing: Parameters<typeof paint>[3]) {
    uniforms.uIds.value?.dispose(); uniforms.uLines.value?.dispose();
    const ids = drawn(1200, 1500, ctx => paint(ctx, 1200, 1500, bearing, false));
    ids.colorSpace = THREE.NoColorSpace;
    ids.minFilter = ids.magFilter = THREE.NearestFilter;
    ids.generateMipmaps = false;
    const lines = drawn(1200, 1500, ctx => paint(ctx, 1200, 1500, bearing, true));
    lines.colorSpace = THREE.NoColorSpace;
    uniforms.uIds.value = ids; uniforms.uLines.value = lines;
    uniforms.uPrint.value = 0;
    stage!.touch();
  }
  return { set, touch: stage.touch };
}
