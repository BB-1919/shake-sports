/* bowling/alley.js — 볼링장 그림(3D). 밝고 반짝이는 놀이 볼링장: 반짝이는 나무 레인 · 바닥 반사 · 네온 · 관중 · 풍선 · 깃발.
 * 모두 three.js 로 직접 만든다(받아 온 그림 · 모형 없음).
 */
import { THREE, FloorMirror, makeEnv, canvasTex, glow, mergeGeos, placed, Trail, Sparks, Crowd } from '../shared/stage.js';
import { DIM, SPOTS, PIN_PROFILE } from './lane.js';

const L = DIM.L, HALF = DIM.half, GUT = DIM.gutter, PITCH = DIM.pitch;
const BACK = -L - DIM.deckBack;                 // 레인 끝
const WALL_X = 5.0, CEIL = 5.2, MASK_Z = -L - 1.12, MASK_Y0 = 0.66, MASK_Y1 = 2.0;
export const BALL_COLORS = [0xff3b4e, 0x2f8bff, 0x24c46b, 0xffb020];
const rnd = (a, b) => a + Math.random() * (b - a);
/* 늘 같은 무늬가 나오게 씨앗 있는 난수 */
function seeded(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/* ───────────── 그림(텍스처) ───────────── */
function woodTex(aniso) {
  const R = seeded(11);
  return canvasTex(512, 1024, (g, w, h) => {
    const boards = 39, bw = w / boards, tones = ['#e9bd7c', '#dfae69', '#f0cb92', '#d9a35c', '#f4d5a2', '#e3b470', '#ecc487'];
    for (let i = 0; i < boards; i++) {
      const x = i * bw;
      g.fillStyle = tones[(R() * tones.length) | 0]; g.fillRect(x, 0, bw + 1, h);
      for (let k = 0; k < 16; k++) {                 // 나뭇결
        const gx = x + R() * bw; g.strokeStyle = `rgba(${R() < 0.5 ? '120,70,20' : '255,235,190'},${0.05 + R() * 0.1})`; g.lineWidth = 0.5 + R();
        g.beginPath(); let y = -20; g.moveTo(gx, y); while (y < h + 20) { y += 40 + R() * 60; g.lineTo(gx + (R() - 0.5) * 2.2, y); } g.stroke();
      }
      const seams = 1 + ((R() * 2) | 0);             // 판자 이음매
      for (let k = 0; k < seams; k++) { g.fillStyle = 'rgba(90,50,10,.35)'; g.fillRect(x, R() * h, bw, 1.5); }
      g.fillStyle = 'rgba(90,50,10,.22)'; g.fillRect(x, 0, 1, h);
    }
  }, { repeat: true, aniso });
}
function pinTex() {
  return canvasTex(8, 256, (g, w, h) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    const band = (y0, y1) => { g.fillStyle = '#e8202f'; g.fillRect(0, h - (y1 / DIM.pinH) * h, w, ((y1 - y0) / DIM.pinH) * h); };
    band(0.236, 0.256); band(0.268, 0.286);
    const gr = g.createLinearGradient(0, h, 0, h - 0.03 / DIM.pinH * h); gr.addColorStop(0, 'rgba(170,170,180,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, h * 0.9, w, h * 0.1);
  });
}
function ballTex(color) {
  const c = new THREE.Color(color), R = seeded(color & 0xffff), hex = k => '#' + c.clone().multiplyScalar(k).getHexString(), hi = c.clone().lerp(new THREE.Color(0xffffff), 0.55).getStyle();
  return canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = hex(0.85); g.fillRect(0, 0, w, h);
    for (let i = 0; i < 46; i++) {                   // 구슬 무늬
      const x = R() * w, y = R() * h, r = 20 + R() * 70;
      const gr = g.createRadialGradient(x, y, 0, x, y, r); const light = R() < 0.5;
      gr.addColorStop(0, light ? hi : hex(0.45)); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalAlpha = 0.28 + R() * 0.3; g.fillStyle = gr;
      for (const dx of [-w, 0, w]) { g.beginPath(); g.ellipse(x + dx, y, r * (1 + R()), r * 0.5, R() * 3.14, 0, 6.283); g.fill(); }
    }
    g.globalAlpha = 1;
    for (let i = 0; i < 7; i++) {                    // 흰 소용돌이 줄
      g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 2 + R() * 5; g.beginPath(); let x = R() * w, y = R() * h; g.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += (R() - 0.3) * 120; y += (R() - 0.5) * 70; g.quadraticCurveTo(x - 30, y + 20, x, y); } g.stroke();
    }
    const hole = (x, y, r) => { g.fillStyle = '#0c0c12'; g.beginPath(); g.ellipse(x, y, r * 1.25, r, 0, 0, 6.283); g.fill(); g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1.5; g.stroke(); };
    hole(250, 100, 9); hole(276, 100, 9); hole(263, 126, 10);      // 손가락 구멍 셋
    g.fillStyle = '#fff'; g.font = '900 34px sans-serif'; g.textAlign = 'center'; g.fillText('★', 380, 150); g.fillText('★', 120, 110);
  }, { aniso: 8 });
}
function neonWallTex() {
  return canvasTex(2048, 512, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const neon = (color, lw, draw) => {
      g.lineJoin = 'round'; g.lineCap = 'round';
      g.shadowColor = color; g.strokeStyle = color;
      g.shadowBlur = 46; g.lineWidth = lw * 1.6; g.globalAlpha = 0.5; draw(); g.stroke();
      g.shadowBlur = 18; g.lineWidth = lw; g.globalAlpha = 1; draw(); g.stroke();
      g.shadowBlur = 0; g.strokeStyle = '#ffffff'; g.lineWidth = lw * 0.35; draw(); g.stroke();
    };
    const star = (cx, cy, r, rot = -Math.PI / 2) => () => { g.beginPath(); for (let i = 0; i < 10; i++) { const a = rot + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; g[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } g.closePath(); };
    const pin = (cx, cy, s) => () => { g.beginPath(); g.moveTo(cx - 20 * s, cy + 95 * s); g.bezierCurveTo(cx - 62 * s, cy + 30 * s, cx - 14 * s, cy - 20 * s, cx - 16 * s, cy - 48 * s); g.bezierCurveTo(cx - 34 * s, cy - 104 * s, cx + 34 * s, cy - 104 * s, cx + 16 * s, cy - 48 * s); g.bezierCurveTo(cx + 14 * s, cy - 20 * s, cx + 62 * s, cy + 30 * s, cx + 20 * s, cy + 95 * s); g.closePath(); };
    const zig = (x0, y0, n, dx, dy) => () => { g.beginPath(); g.moveTo(x0, y0); for (let i = 1; i <= n; i++) g.lineTo(x0 + i * dx, y0 + (i % 2 ? dy : 0)); };
    // 가운데 글자
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '400 230px "Black Han Sans","Jua",sans-serif';
    const text = '스트라이크!';
    g.shadowColor = '#ff3fa4'; g.shadowBlur = 60; g.lineJoin = 'round'; g.strokeStyle = '#ff3fa4'; g.lineWidth = 26; g.globalAlpha = 0.55; g.strokeText(text, w / 2, h / 2 + 6);
    g.globalAlpha = 1; g.shadowBlur = 26; g.lineWidth = 12; g.strokeText(text, w / 2, h / 2 + 6);
    g.shadowBlur = 0; g.fillStyle = '#fff6fb'; g.fillText(text, w / 2, h / 2 + 6);
    // 양옆 네온 그림
    neon('#35e0ff', 11, pin(250, 250, 1.75)); neon('#ffe14a', 9, star(105, 140, 62)); neon('#7dff6a', 8, star(400, 400, 40)); neon('#ffe14a', 8, zig(40, 440, 7, 44, -40));
    neon('#35e0ff', 11, pin(w - 250, 250, 1.75)); neon('#ffe14a', 9, star(w - 105, 140, 62)); neon('#7dff6a', 8, star(w - 400, 400, 40)); neon('#ff9a3c', 8, zig(w - 348, 440, 7, 44, -40));
    neon('#ff9a3c', 8, () => { g.beginPath(); g.arc(420, 120, 46, 0, 6.283); }); neon('#c77dff', 8, () => { g.beginPath(); g.arc(w - 420, 120, 46, 0, 6.283); });
  }, { aniso: 4 });
}
/* 핀 위 전광판(레인마다 한 칸) — 글자는 바뀔 때만 다시 그린다 */
function makeBoard() {
  const cv = document.createElement('canvas'); cv.width = 640; cv.height = 440;
  const g = cv.getContext('2d'), tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const st = { text: '', color: '#ffe14a', sub: '' };
  const draw = () => {
    g.fillStyle = '#0b1030'; g.fillRect(0, 0, 640, 440);
    g.fillStyle = 'rgba(255,255,255,.07)'; for (let y = 0; y < 440; y += 8) g.fillRect(0, y, 640, 2);          // 전광판 줄무늬
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.shadowColor = st.color; g.shadowBlur = 30; g.fillStyle = st.color;
    let fs = st.sub ? 190 : 200; g.font = '400 ' + fs + 'px "Black Han Sans","Jua",sans-serif';
    const tw = g.measureText(st.text).width; if (tw > 580) { fs = Math.floor(fs * 580 / tw); g.font = '400 ' + fs + 'px "Black Han Sans","Jua",sans-serif'; }
    g.fillText(st.text, 320, st.sub ? 170 : 226);
    if (st.sub) { g.shadowBlur = 14; g.fillStyle = '#ffffff'; g.font = '400 92px "Jua",sans-serif'; g.fillText(st.sub, 320, 338); }
    g.shadowBlur = 0; tex.needsUpdate = true;
  };
  return { tex, set(text, color, sub) { if (text === st.text && color === st.color && sub === st.sub) return; st.text = text; st.color = color || '#ffe14a'; st.sub = sub || ''; draw(); }, redraw: draw };
}

/* ───────────── 바닥(레인 · 거터 · 어프로치를 한 장으로) ───────────── */
function makeFloor(wood, mirror) {
  const z0 = 7, z1 = BACK, geo = new THREE.PlaneGeometry(WALL_X * 2, z0 - z1, 1, 1);
  geo.rotateX(-Math.PI / 2); geo.translate(0, 0, (z0 + z1) / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: { tWood: { value: wood }, tMirror: { value: mirror.texture }, uMirror: { value: mirror.matrix }, uMirrorOn: { value: 1 }, uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uPulse: { value: 0 }, uTint: { value: new THREE.Color(0xffe14a) } },
    vertexShader: `varying vec3 vW; varying vec4 vMir; uniform mat4 uMirror;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vMir = uMirror * w; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `varying vec3 vW; varying vec4 vMir; uniform sampler2D tWood; uniform sampler2D tMirror; uniform float uMirrorOn; uniform float uTime; uniform vec3 uCam; uniform float uPulse; uniform vec3 uTint;
      const float PITCH = ${PITCH.toFixed(4)}; const float HALF = ${HALF.toFixed(4)}; const float GUT = ${GUT.toFixed(4)}; const float LEN = ${L.toFixed(4)};
      float tri(vec2 p, float w, float h){ return step(0.0, p.y) * step(p.y, h) * step(abs(p.x), w * p.y / h); }
      void main(){
        float k = floor(vW.x / PITCH + 0.5), lx = vW.x - k * PITCH, alx = abs(lx), z = vW.z;
        vec3 col; float gloss = 0.5; vec3 emit = vec3(0.0);
        if (z > 0.0) {                                               // 서는 곳(어프로치)
          col = texture2D(tWood, vec2(vW.x / (HALF * 2.0), z / 2.4 + 0.37)).rgb * vec3(1.06, 1.0, 0.9);
          col *= 1.0 - 0.75 * smoothstep(0.035, 0.0, z);            // 파울 라인
          float d = 0.0; for (int i = 0; i < 7; i++) { float px = (float(i) - 3.0) * 0.1368; d = max(d, smoothstep(0.016, 0.011, length(vec2(lx - px, z - 0.9)))); }
          if (alx < HALF) col = mix(col, vec3(0.2, 0.1, 0.05), d * 0.8);
          gloss = 0.42;
        } else if (alx < HALF) {                                     // 레인
          col = texture2D(tWood, vec2(lx / (HALF * 2.0) + 0.5, z / 2.4)).rgb;
          float a = 0.0; for (int i = 0; i < 7; i++) { float fi = float(i) - 3.0; a = max(a, tri(vec2(lx - fi * 0.1368, -(z + 4.2 + (3.0 - abs(fi)) * 0.16)), 0.034, 0.17)); }
          col = mix(col, vec3(0.42, 0.13, 0.08), a * 0.85);          // 화살표
          float sp = 0.0;                                            // 핀 자리 점
          for (int r = 0; r < 4; r++) for (int i = 0; i < 4; i++) { if (i > r) continue; vec2 c = vec2((float(i) - float(r) * 0.5) * 0.3048, -LEN - float(r) * 0.26396); sp = max(sp, smoothstep(0.03, 0.022, length(vec2(lx, z) - c))); }
          col = mix(col, vec3(0.25, 0.14, 0.08), sp * 0.6 * step(abs(k), 0.5));
          gloss = 0.62;
        } else if (alx < HALF + GUT) {                               // 거터(옆 레인 것 — 우리 레인은 진짜 홈이 따로 있다)
          if (abs(k) < 0.5 && z > ${(BACK + 0.001).toFixed(3)}) discard;
          float t = (alx - HALF) / GUT; float curve = abs(t * 2.0 - 1.0);
          col = mix(vec3(0.03, 0.06, 0.16), vec3(0.12, 0.25, 0.5), curve * curve); gloss = 0.2;
        } else {                                                     // 레인 사이 턱 + 달리는 불빛
          col = vec3(0.04, 0.3, 0.38); gloss = 0.3;
          float line = smoothstep(0.02, 0.008, abs(alx - (HALF + GUT + 0.05)));
          float run = fract(z * 0.35 + uTime * 0.55 + k * 0.37); float on = smoothstep(0.0, 0.08, run) * smoothstep(0.55, 0.2, run);
          vec3 lc = mod(k + (lx > 0.0 ? 1.0 : 0.0), 2.0) < 0.5 ? vec3(1.0, 0.25, 0.75) : vec3(0.2, 0.85, 1.0);
          emit += lc * line * (0.5 + 2.6 * on + uPulse * 3.0);
          col = mix(col, lc * 0.4, line * 0.6);
        }
        // 빛: 핀 쪽이 더 밝고, 천장 등 아래가 띠처럼 밝다
        float light = 0.82 + 0.5 * smoothstep(-LEN + 3.0, -LEN - 0.6, z) + 0.07 * cos(z * 2.094) - 0.22 * smoothstep(2.5, 7.0, z);
        col *= light;
        col *= 1.0 - 0.55 * smoothstep(${(BACK + 0.5).toFixed(3)}, ${BACK.toFixed(3)}, z);      // 맨 끝은 가림판 그늘
        // 바닥에 비친 그림
        vec3 V = normalize(uCam - vW); float nv = clamp(V.y, 0.0, 1.0);
        float fres = mix(0.07, 0.8, pow(1.0 - nv, 3.4)) * gloss * 1.2;
        vec3 refl;
        if (uMirrorOn > 0.5) {
          vec4 m = vMir; float wob = (texture2D(tWood, vec2(lx * 3.0, z * 0.7)).r - 0.7) * 0.012 * m.w; m.x += wob;
          vec2 px = vec2(0.004, 0.0025) * m.w;
          refl = (texture2DProj(tMirror, m).rgb * 2.0 + texture2DProj(tMirror, m + vec4(px.x, 0.0, 0.0, 0.0)).rgb + texture2DProj(tMirror, m - vec4(px.x, 0.0, 0.0, 0.0)).rgb + texture2DProj(tMirror, m + vec4(0.0, px.y, 0.0, 0.0)).rgb + texture2DProj(tMirror, m - vec4(0.0, px.y, 0.0, 0.0)).rgb) / 6.0;
        } else {                                                     // 가벼운 모드: 비친 것처럼 보이는 밝은 띠만
          float far = smoothstep(-2.0, -LEN, z); refl = mix(vec3(0.25, 0.22, 0.3), vec3(1.3, 0.9, 1.2), far) * (0.5 + 0.5 * cos(lx * 9.0)) * 0.8;
        }
        col = col * (1.0 - fres * 0.45) + refl * fres + emit + uTint * uPulse * 0.12 * step(alx, HALF);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = -2;
  return mesh;
}

/* 옆벽: 밝은 색 띠 + 핀 쪽으로 달려가는 불빛 기둥 */
function makeSideWall(sign) {
  const z0 = 7, z1 = MASK_Z - 0.2, geo = new THREE.PlaneGeometry(z0 - z1, CEIL, 1, 1);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPulse: { value: 0 } },
    vertexShader: 'varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `varying vec2 vUv; varying vec3 vW; uniform float uTime; uniform float uPulse;
      void main(){
        float y = vW.y, z = vW.z;
        vec3 a = vec3(0.07, 0.1, 0.4), b = vec3(0.26, 0.09, 0.44), c = vec3(0.03, 0.34, 0.47);
        vec3 col = mix(a, b, smoothstep(0.0, ${CEIL.toFixed(1)}, y));
        float diag = fract((z + y * 0.9) / 2.6);                     // 비스듬한 큰 줄무늬
        col = mix(col, c, step(0.5, diag) * 0.55);
        col = mix(col, vec3(0.95, 0.66, 0.12), step(0.93, diag) * 0.85);
        float bar = smoothstep(0.07, 0.03, abs(fract(z / 1.5) - 0.5)) * step(0.25, y) * step(y, 2.15);          // 세로 불빛 기둥
        float run = fract(-z / 9.0 + uTime * 0.35); float on = smoothstep(0.0, 0.1, run) * smoothstep(0.6, 0.15, run);
        vec3 lc = mix(vec3(1.0, 0.3, 0.75), vec3(0.25, 0.9, 1.0), step(0.5, fract(z / 3.0)));
        col = col * (0.9 + 0.25 * smoothstep(-2.0, ${(-L).toFixed(1)}, z)) + lc * bar * (0.45 + 2.4 * on + 2.5 * uPulse);
        col *= 0.75 + 0.25 * smoothstep(0.0, 0.5, y);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.rotation.y = sign > 0 ? -Math.PI / 2 : Math.PI / 2; m.position.set(sign * WALL_X, CEIL / 2, (z0 + z1) / 2);
  return m;
}

/* ───────────── 볼링장 짓기 ───────────── */
export function buildAlley(stage) {
  const renderer = stage.renderer, aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x10163a);
  const camera = new THREE.PerspectiveCamera(42, 1.44, 0.08, 80);
  const A = { scene, camera, L, time: 0, pulse: 0 };

  scene.environment = makeEnv(renderer, [
    { color: 0xfff4e0, pos: [0, 5.5, 0], size: [8, 8], power: 4.5 }, { color: 0xff5fc0, pos: [-5.5, 1.5, -1], size: [5, 4], power: 2.6 },
    { color: 0x40d8ff, pos: [5.5, 1.5, -1], size: [5, 4], power: 2.6 }, { color: 0xffe08a, pos: [0, 1.5, -5.5], size: [8, 3], power: 3.2 }, { color: 0xffffff, pos: [0, 2.5, 5.5], size: [6, 3], power: 1.6 },
  ], 0x2a3358);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x6a78c0, 0.78));
  const key = new THREE.DirectionalLight(0xfff1dc, 1.25); key.position.set(1.5, 6, 5); scene.add(key);
  const deckSpot = new THREE.SpotLight(0xffffff, 13, 9, 0.62, 0.7, 1.6); deckSpot.position.set(0, 3.0, -L + 2.4); deckSpot.target.position.set(0, 0.1, -L - 0.5); scene.add(deckSpot, deckSpot.target);
  const pinkL = new THREE.PointLight(0xff4fb0, 9, 12, 1.8); pinkL.position.set(-2.6, 1.5, -L + 1.2); scene.add(pinkL);
  const cyanL = new THREE.PointLight(0x35d8ff, 9, 12, 1.8); cyanL.position.set(2.6, 1.5, -L + 1.2); scene.add(cyanL);
  A.lights = { key, deckSpot, pinkL, cyanL };

  /* 바닥 + 반사 */
  const mirror = A.mirror = new FloorMirror({ y: 0 });
  const wood = woodTex(aniso);
  const floor = A.floor = makeFloor(wood, mirror); scene.add(floor);
  mirror.hide.push(floor);
  const noMirror = o => { mirror.hide.push(o); return o; };

  /* 우리 레인의 진짜 거터(반원 홈) */
  {
    const len = -BACK + 0.0, g = new THREE.PlaneGeometry(GUT, len, 8, 1); g.rotateX(-Math.PI / 2);
    const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const t = p.getX(i) / GUT + 0.5; p.setY(i, -0.055 * Math.sin(Math.PI * t)); } g.computeVertexNormals();
    const m = new THREE.MeshStandardMaterial({ color: 0x0d2a6b, roughness: 0.42, metalness: 0.0, envMapIntensity: 0.45 });
    for (const s of [-1, 1]) { const mesh = new THREE.Mesh(g, m); mesh.position.set(s * (HALF + GUT / 2), 0, -len / 2); scene.add(mesh); }
    // 범퍼(아이용 난간) — 켜면 보인다
    const bg = new THREE.CapsuleGeometry(0.035, len - 1.2, 4, 10); bg.rotateX(Math.PI / 2);
    const bm = new THREE.MeshStandardMaterial({ color: 0xffd23f, roughness: 0.3, metalness: 0.1, emissive: 0x7a5200, emissiveIntensity: 0.6 });
    A.bumpers = new THREE.Group();
    for (const s of [-1, 1]) { const b = new THREE.Mesh(bg, bm); b.position.set(s * (HALF + 0.05), 0.075, -len / 2 + 0.3); A.bumpers.add(b); }
    A.bumpers.visible = false; scene.add(A.bumpers);
  }

  /* 벽 · 천장 */
  const wallL = makeSideWall(-1), wallR = makeSideWall(1); scene.add(wallL, wallR); A.walls = [wallL, wallR];
  {
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(WALL_X * 2, 7 - MASK_Z + 0.4), new THREE.MeshBasicMaterial({ color: 0x141a45 }));
    ceil.rotation.x = Math.PI / 2; ceil.position.set(0, CEIL, (7 + MASK_Z) / 2); scene.add(ceil);
    // 천장 등(밝은 판) — 레인에 비쳐 길게 빛난다
    const parts = [], bars = [];
    for (let z = 3.5; z > -L; z -= 3.0) for (let k = -2; k <= 2; k++) parts.push(placed(new THREE.PlaneGeometry(1.05, 0.34), k * PITCH, CEIL - 0.03, z, Math.PI / 2));
    scene.add(new THREE.Mesh(mergeGeos(parts), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff6e0).multiplyScalar(2.6) })));
    for (let z = 2.0; z > -L; z -= 3.0) bars.push(placed(new THREE.BoxGeometry(WALL_X * 2, 0.12, 0.12), 0, CEIL - 0.45, z));       // 들보
    scene.add(noMirror(new THREE.Mesh(mergeGeos(bars), new THREE.MeshLambertMaterial({ color: 0x2a3170 }))));
    const back = new THREE.Mesh(new THREE.PlaneGeometry(WALL_X * 2, 6), new THREE.MeshBasicMaterial({ color: 0x1a2158 })); back.position.set(0, 3, 7); back.rotation.y = Math.PI; scene.add(noMirror(back));
  }

  /* 핀 위 가림판(전광판) + 뒤 구덩이 */
  {
    const boards = A.boards = [];
    for (let k = -2; k <= 2; k++) {
      const b = makeBoard(); boards.push(b);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(PITCH - 0.1, MASK_Y1 - MASK_Y0 - 0.1), new THREE.MeshBasicMaterial({ map: b.tex, color: new THREE.Color(1.5, 1.5, 1.5) }));
      m.position.set(k * PITCH, (MASK_Y0 + MASK_Y1) / 2, MASK_Z + 0.03); scene.add(m);
      b.set(k === 0 ? '준비!' : String(k + 3) + '번 레인', k === 0 ? '#ffe14a' : ['#35e0ff', '#ff6fbf', '#7dff6a', '#ffb84d'][(k + 2 + (k > 0 ? -1 : 0)) % 4]);
    }
    A.board = boards[2];
    const frame = mergeGeos([placed(new THREE.BoxGeometry(WALL_X * 2, MASK_Y1 - MASK_Y0, 0.12), 0, (MASK_Y0 + MASK_Y1) / 2, MASK_Z - 0.05),
      ...[-2.5, -1.5, -0.5, 0.5, 1.5, 2.5].map(k => placed(new THREE.BoxGeometry(0.1, MASK_Y1, 0.9), k * PITCH, MASK_Y1 / 2, MASK_Z + 0.1 - 0.45))]);
    scene.add(new THREE.Mesh(frame, new THREE.MeshStandardMaterial({ color: 0x232a6e, roughness: 0.5, metalness: 0.3 })));
    // 핀 비추는 등(가림판 아래 밝은 띠)
    const strip = new THREE.Mesh(new THREE.BoxGeometry(WALL_X * 2, 0.028, 0.06), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffe9c0).multiplyScalar(1.35) }));
    strip.position.set(0, MASK_Y0 - 0.03, MASK_Z + 0.12); scene.add(strip);
    const neonTop = new THREE.Mesh(new THREE.BoxGeometry(WALL_X * 2, 0.06, 0.06), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff3fa4).multiplyScalar(3.0) }));
    neonTop.position.set(0, MASK_Y1 + 0.04, MASK_Z + 0.04); scene.add(neonTop); A.neonTop = neonTop;
    // 구덩이 안쪽(어둡게) · 뒤 장막
    const pit = new THREE.Mesh(new THREE.PlaneGeometry(WALL_X * 2, 1.0), new THREE.MeshBasicMaterial({ color: 0x05060f })); pit.rotation.x = -Math.PI / 2; pit.position.set(0, -0.26, BACK - 0.5); scene.add(pit);
    const curtain = new THREE.Mesh(new THREE.PlaneGeometry(WALL_X * 2, 1.2), new THREE.MeshLambertMaterial({ color: 0x1a1030 })); curtain.position.set(0, 0.3, BACK - 0.95); scene.add(curtain);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(WALL_X * 2, 0.26, 0.04), new THREE.MeshLambertMaterial({ color: 0x0c0e24 })); lip.position.set(0, -0.13, BACK - 0.02); scene.add(lip);
  }
  /* 뒷벽: 큰 네온 간판 + 도는 전구 */
  {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(WALL_X * 2, CEIL - MASK_Y1), new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uPulse: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vUv; uniform float uTime; uniform float uPulse;
        void main(){ vec2 p = (vUv - 0.5) * vec2(${(WALL_X * 2).toFixed(1)}, ${(CEIL - MASK_Y1).toFixed(1)});
          float a = atan(p.y + 0.4, p.x), r = length(p + vec2(0.0, 0.4));
          float rays = step(0.5, fract(a * 3.8197 + uTime * 0.05));                 // 햇살 무늬
          vec3 col = mix(vec3(0.09, 0.07, 0.4), vec3(0.17, 0.09, 0.5), rays);
          col = mix(col, vec3(0.55, 0.14, 0.5), smoothstep(3.4, 0.2, r) * 0.55);
          col *= 0.9 + 0.5 * uPulse;
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` }));
    wall.position.set(0, (CEIL + MASK_Y1) / 2, MASK_Z - 0.12); scene.add(wall); A.backWall = wall;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(9.4, 2.35), new THREE.MeshBasicMaterial({ map: neonWallTex(), transparent: true, color: new THREE.Color(2.2, 2.2, 2.2), depthWrite: false }));
    sign.position.set(0, 3.5, MASK_Z - 0.06); scene.add(sign); A.sign = sign;
    // 간판 둘레 전구(차례로 켜진다)
    const n = 64, bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), n), m4 = new THREE.Matrix4();
    const W = 5.3, Hh = 1.02; let i = 0;
    for (let k = 0; k < n; k++) {
      const t = k / n * 4; let x, y;
      if (t < 1) { x = -W / 2 + W * t; y = Hh; } else if (t < 2) { x = W / 2; y = Hh - 2 * Hh * (t - 1); } else if (t < 3) { x = W / 2 - W * (t - 2); y = -Hh; } else { x = -W / 2; y = -Hh + 2 * Hh * (t - 3); }
      m4.makeTranslation(x, 3.52 + y, MASK_Z - 0.02); bulbs.setMatrixAt(i++, m4);
    }
    bulbs.instanceMatrix.needsUpdate = true; scene.add(bulbs); A.bulbs = bulbs; A.bulbN = n; A._bc = new THREE.Color();
  }

  /* 옆 레인 핀 · 우리 핀 */
  const prof = (() => {                                  // 핀 겉모양 곡선을 부드럽게 다듬어 높이 고른 점들로
    const pts = PIN_PROFILE.map(([r, y]) => new THREE.Vector2(r, y)), curve = new THREE.SplineCurve(pts.slice(1, -1)), raw = curve.getPoints(160), out = [new THREE.Vector2(0, 0)];
    for (let i = 0; i <= 36; i++) { const y = 0.0005 + (DIM.pinH - 0.004) * i / 36; let best = raw[0]; for (const p of raw) if (Math.abs(p.y - y) < Math.abs(best.y - y)) best = p; out.push(new THREE.Vector2(Math.max(0.004, best.x), y)); }
    out.push(new THREE.Vector2(0, DIM.pinH)); return out;
  })();
  const pinGeo = new THREE.LatheGeometry(prof, 22);
  { const uv = pinGeo.attributes.uv, pos = pinGeo.attributes.position; for (let i = 0; i < uv.count; i++) uv.setY(i, pos.getY(i) / DIM.pinH); }
  const pinGeoC = pinGeo.clone(); pinGeoC.translate(0, -DIM.pinCom, 0);
  const pinMat = new THREE.MeshStandardMaterial({ color: 0xececf0, map: pinTex(), roughness: 0.26, metalness: 0.0, envMapIntensity: 0.5 });
  {
    const inst = new THREE.InstancedMesh(pinGeo, pinMat, 40), m4 = new THREE.Matrix4(); let i = 0;
    for (const k of [-2, -1, 1, 2]) for (const s of SPOTS) { m4.makeTranslation(k * PITCH + s[0], 0, -L + s[1]); inst.setMatrixAt(i++, m4); }
    inst.instanceMatrix.needsUpdate = true; scene.add(inst);
  }
  A.pins = [];
  for (let i = 0; i < 10; i++) { const m = new THREE.Mesh(pinGeoC, pinMat); m.position.set(SPOTS[i][0], DIM.pinCom, -L + SPOTS[i][1]); scene.add(m); A.pins.push(m); }
  /* 핀 · 공 밑 그림자(둥근 얼룩) */
  const blobTex = canvasTex(64, 64, (g, w) => { const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); r.addColorStop(0, 'rgba(0,0,0,.62)'); r.addColorStop(0.5, 'rgba(0,0,0,.3)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, w, w); });
  const blobMat = new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false });
  const blobGeo = new THREE.PlaneGeometry(1, 1); blobGeo.rotateX(-Math.PI / 2);
  A.pinBlobs = new THREE.InstancedMesh(blobGeo, blobMat, 10); A.pinBlobs.renderOrder = -1; A.pinBlobs.frustumCulled = false; scene.add(noMirror(A.pinBlobs));
  A.ballBlob = new THREE.Mesh(blobGeo, blobMat); A.ballBlob.renderOrder = -1; scene.add(noMirror(A.ballBlob));

  /* 공 */
  const ballMats = BALL_COLORS.map(c => new THREE.MeshPhysicalMaterial({ map: ballTex(c), roughness: 0.16, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.25 }));
  const ball = A.ball = new THREE.Mesh(new THREE.SphereGeometry(DIM.ballR, 40, 28), ballMats[0]); scene.add(ball);
  A.setBallColor = i => { ball.material = ballMats[i % 4]; A.ballColor = BALL_COLORS[i % 4]; trail.color.set(BALL_COLORS[i % 4]).lerp(new THREE.Color(0xffffff), 0.35); ring.material.color.set(BALL_COLORS[i % 4]).multiplyScalar(2.5); guide.material.color.set(BALL_COLORS[i % 4]).lerp(new THREE.Color(0xffffff), 0.55).multiplyScalar(1.5); ballGlow.material.color.set(BALL_COLORS[i % 4]); };
  const trail = A.trail = new Trail({ n: 30, width: 0.085, gain: 0.85 }); scene.add(trail.mesh);
  const ballGlow = A.ballGlow = glow(0xffffff, 0.7, 0); scene.add(noMirror(ballGlow));
  // 힘 모으는 고리(단추를 누르고 있는 동안)
  const ring = A.ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.014, 8, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  ring.rotation.x = Math.PI / 2; scene.add(noMirror(ring));
  // 가는 길 안내(앞으로 흐르는 화살 무늬)
  const guideTex = canvasTex(64, 256, (g, w, h) => { g.clearRect(0, 0, w, h); g.strokeStyle = '#fff'; g.lineWidth = 13; g.lineCap = 'round'; g.lineJoin = 'round'; for (let y = 18; y < h; y += 64) { g.beginPath(); g.moveTo(11, y + 30); g.lineTo(w / 2, y); g.lineTo(w - 11, y + 30); g.stroke(); } }, { repeat: true });
  const gg = new THREE.PlaneGeometry(0.34, 5.0, 1, 10); gg.rotateX(-Math.PI / 2); gg.translate(0, 0, -2.5 - 0.35);
  { const col = new Float32Array(gg.attributes.position.count * 4), p = gg.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 - (Math.abs(p.getZ(i)) - 0.35) / 5.0; col.set([1, 1, 1, Math.min(1, k * 1.5)], i * 4); } gg.setAttribute('color', new THREE.BufferAttribute(col, 4)); }
  guideTex.repeat.set(1, 1.5);
  const guide = A.guide = new THREE.Mesh(gg, new THREE.MeshBasicMaterial({ map: guideTex, transparent: true, vertexColors: true, depthWrite: false, opacity: 0.9, blending: THREE.AdditiveBlending }));
  guide.position.y = 0.004; guide.renderOrder = 1; scene.add(noMirror(guide)); A.guideTex = guideTex;

  A.sparks = new Sparks(260, { size: 0.11 }); scene.add(A.sparks.points);

  /* 핀 치우는 막대 · 핀 세우는 판 */
  {
    const bar = A.sweepBar = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(HALF * 2 + GUT * 2 + 0.06, 0.13, 0.06), new THREE.MeshStandardMaterial({ color: 0xffc928, roughness: 0.35, metalness: 0.2 }));
    const lite = new THREE.Mesh(new THREE.BoxGeometry(HALF * 2 + GUT * 2, 0.025, 0.07), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff3b4e).multiplyScalar(2.4) }));
    bar.add(body, lite); bar.position.set(0, 1.4, -L + 0.45); bar.visible = false; scene.add(bar);
    const table = A.table = new THREE.Mesh(new THREE.BoxGeometry(HALF * 2 + 0.2, 0.07, 1.05), new THREE.MeshStandardMaterial({ color: 0x2a2f55, roughness: 0.45, metalness: 0.5 }));
    table.position.set(0, 1.5, -L - 0.4); table.visible = false; scene.add(table);
  }

  /* 꾸밈: 관중석 · 깃발 줄 · 풍선 · 공 받침대 */
  {
    // 양옆 2층 관중석
    const decks = [], rails = [], seats = [];
    for (const s of [-1, 1]) {
      decks.push(placed(new THREE.BoxGeometry(1.15, 0.16, L + 6), s * (WALL_X - 0.57), 2.28, (4 - L) / 2 - 1));
      rails.push(placed(new THREE.BoxGeometry(0.05, 0.05, L + 6), s * (WALL_X - 1.12), 2.86, (4 - L) / 2 - 1));
      for (let z = 3.5; z > -L - 0.8; z -= 0.75) rails.push(placed(new THREE.BoxGeometry(0.035, 0.5, 0.035), s * (WALL_X - 1.12), 2.6, z));
      for (let row = 0; row < 2; row++) for (let z = 3.2 - row * 0.3; z > -L - 0.6; z -= 0.62) seats.push({ x: s * (WALL_X - 0.88 + row * 0.42), y: 2.36 + row * 0.26, z: z + rnd(-0.08, 0.08), ry: -s * Math.PI / 2 + rnd(-0.3, 0.3), s: rnd(0.86, 1.06) });
    }
    scene.add(new THREE.Mesh(mergeGeos(decks), new THREE.MeshLambertMaterial({ color: 0x8f9be0 })));
    scene.add(noMirror(new THREE.Mesh(mergeGeos(rails), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffe14a).multiplyScalar(1.7) }))));
    A.crowd = new Crowd(seats); scene.add(noMirror(A.crowd.group));
    // 깃발 줄(세모 깃발이 천장을 가로지른다)
    const flags = [], cols = [0xff4d5e, 0xffd23f, 0x27c46b, 0x2f8bff, 0xff6fae, 0xffffff];
    for (let z = 1.5, r = 0; z > -L; z -= 3.0, r++) {
      for (let i = 0; i < 20; i++) {
        const x = -WALL_X + 0.25 + i * (WALL_X * 2 - 0.5) / 19, sag = 0.42 * (1 - Math.pow((i - 9.5) / 9.5, 2)), y = CEIL - 0.75 - sag;
        const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([x - 0.2, y, z, x + 0.2, y, z, x, y - 0.42, z], 3)); tri.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
        flags.push({ g: tri, color: cols[(i + r) % cols.length] });
      }
    }
    scene.add(noMirror(new THREE.Mesh(mergeGeos(flags), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }))));
    // 풍선 다발
    const spots = [[-4.3, -L + 0.4], [4.3, -L + 0.4], [-4.45, -5], [4.45, -5], [-4.4, 1.6], [4.4, 1.6], [-2.85, -L - 0.2], [2.85, -L - 0.2]], bal = [];
    for (const [bx, bz] of spots) for (let i = 0; i < 5; i++) bal.push({ x: bx + rnd(-0.28, 0.28), y: 1.25 + i * 0.2 + rnd(0, 0.25), z: bz + rnd(-0.28, 0.28), c: cols[(Math.random() * 5) | 0], ph: rnd(0, 6.28) });
    const bg = new THREE.SphereGeometry(0.19, 14, 10); bg.scale(1, 1.18, 1);
    const balloons = A.balloons = new THREE.InstancedMesh(bg, new THREE.MeshStandardMaterial({ roughness: 0.18, metalness: 0.0, envMapIntensity: 1.2 }), bal.length); A.balloonData = bal;
    const c = new THREE.Color(); bal.forEach((b, i) => balloons.setColorAt(i, c.set(b.c))); scene.add(noMirror(balloons));
    const strings = []; for (const b of bal) strings.push(b.x, b.y - 0.2, b.z, b.x * 0.985, 0.02, b.z);
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(strings, 3));
    scene.add(noMirror(new THREE.LineSegments(sg, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 }))));
    // 공 돌아오는 받침대(왼쪽 앞) + 색색 공
    const rack = new THREE.Group();
    const hood = new THREE.Mesh(mergeGeos([placed(new THREE.BoxGeometry(0.34, 0.3, 1.5), 0, 0.15, 0), placed(new THREE.CylinderGeometry(0.17, 0.17, 0.34, 18, 1, false, 0, Math.PI), 0, 0.3, -0.45, 0, Math.PI / 2, Math.PI / 2), placed(new THREE.BoxGeometry(0.42, 0.05, 0.95), 0, 0.33, 0.25)]), new THREE.MeshStandardMaterial({ color: 0xff3b6e, roughness: 0.3, metalness: 0.25 }));
    rack.add(hood);
    [0x24c46b, 0xffb020, 0x8a5cff, 0x2f8bff].forEach((col, i) => { const b = new THREE.Mesh(new THREE.SphereGeometry(DIM.ballR, 24, 16), new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.08 })); b.position.set(0, 0.36 + DIM.ballR, 0.6 - i * 0.235); rack.add(b); });
    rack.position.set(-(HALF + GUT + 0.2), 0, 1.9); scene.add(rack);
    const rack2 = rack.clone(); rack2.position.x = PITCH + HALF + GUT + 0.2; scene.add(rack2);
  }
  /* 무대 조명 기둥(천장에서 내려오는 빛줄기) */
  {
    const cone = new THREE.ConeGeometry(0.9, 4.4, 20, 1, true); cone.translate(0, -2.2, 0);
    A.beams = [];
    [[-2.9, -L + 1.2, 0xff4fb0], [2.9, -L + 1.2, 0x35d8ff], [-1.0, -L + 0.2, 0xffe14a], [1.0, -L + 0.2, 0x7dff6a]].forEach(([x, z, c], i) => {
      const m = new THREE.Mesh(cone, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.04, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      m.position.set(x, CEIL - 0.2, z); scene.add(noMirror(m)); A.beams.push({ m, ph: i * 1.7 });
    });
  }

  /* ───────────── 매 프레임 ───────────── */
  const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler();
  A.update = (dt, fx = 1) => {
    A.time += dt; A.pulse = Math.max(0, A.pulse - dt * 0.9);
    const t = A.time, u = floor.material.uniforms;
    u.uTime.value = t; u.uPulse.value = A.pulse; u.uCam.value.copy(camera.position);
    for (const w of A.walls) { w.material.uniforms.uTime.value = t; w.material.uniforms.uPulse.value = A.pulse; }
    A.backWall.material.uniforms.uTime.value = t; A.backWall.material.uniforms.uPulse.value = A.pulse;
    A.guideTex.offset.y = (t * 0.9) % 1;
    if (fx > 0.3 || (Math.floor(t * 8) !== Math.floor((t - dt) * 8))) {
      const n = A.bulbN, step = Math.floor(t * (6 + A.pulse * 14));
      for (let i = 0; i < n; i++) { const on = (i + step) % 4 === 0 || A.pulse > 0.75; A.bulbs.setColorAt(i, A._bc.setRGB(on ? 3.4 : 0.5, on ? 2.9 : 0.42, on ? 1.5 : 0.2)); }
      A.bulbs.instanceColor.needsUpdate = true;
    }
    A.sign.material.color.setScalar(2.0 + 0.35 * Math.sin(t * 2.3) + A.pulse * 1.6);
    A.neonTop.material.color.setHSL((t * 0.08) % 1, 1, 0.55).multiplyScalar(3.0);
    for (const b of A.beams) { b.m.rotation.z = Math.sin(t * 0.6 + b.ph) * 0.28; b.m.rotation.x = Math.cos(t * 0.45 + b.ph) * 0.2; b.m.material.opacity = 0.035 + 0.1 * A.pulse; }
    if (fx > 0.3) {
      A.crowd.update(dt, fx);
      const bal = A.balloonData; for (let i = 0; i < bal.length; i++) { const b = bal[i]; _p.set(b.x + Math.sin(t * 0.7 + b.ph) * 0.03, b.y + Math.sin(t * 1.1 + b.ph) * 0.035, b.z); _m4.makeTranslation(_p.x, _p.y, _p.z); A.balloons.setMatrixAt(i, _m4); }
      A.balloons.instanceMatrix.needsUpdate = true;
    }
    A.sparks.update(dt);
  };
  /* 핀 밑 그림자를 핀 자리에 맞춘다 */
  A.syncBlobs = () => {
    for (let i = 0; i < 10; i++) {
      const m = A.pins[i], k = m.visible ? Math.max(0, 1 - Math.max(0, m.position.y - DIM.pinCom) / 0.35) : 0, s = 0.26 * k;
      _p.set(m.position.x, 0.003, m.position.z); _s.set(s, 1, s); _m4.compose(_p, _q.identity(), _s); A.pinBlobs.setMatrixAt(i, _m4);
    }
    A.pinBlobs.instanceMatrix.needsUpdate = true;
    const b = A.ball, kb = b.visible ? Math.max(0, 1 - Math.max(0, b.position.y - DIM.ballR) / 0.6) : 0;
    A.ballBlob.position.set(b.position.x, 0.004, b.position.z); A.ballBlob.scale.setScalar(0.42 * kb + 0.0001); A.ballBlob.visible = b.position.y > 0.05;
  };
  /* 번쩍(스트라이크 · 스페어) */
  A.cheer = (amount = 1) => { A.pulse = Math.max(A.pulse, amount); A.crowd.cheer(amount); };
  A.setMirror = on => { mirror.enabled = !!on; floor.material.uniforms.uMirrorOn.value = on ? 1 : 0; };
  return A;
}
