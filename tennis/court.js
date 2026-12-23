/* tennis/court.js — 테니스 경기장 그림(3D). 밝은 낮 경기장: 하드 코트(또는 잔디 코트) · 꽉 찬 관중석 · 전광판 · 비행선.
 *  하늘 빛 = Poly Haven HDRI(CC0) · 코트 결 · 잔디 · 그물 · 펜스 = ambientCG 재질(CC0) — assets/env · assets/tex.
 *  해(그림자 내는 빛)는 HDRI 속 해 자리에 맞춘다(하늘 그림을 옆으로 돌려 해가 카메라 왼쪽 뒤에서 비치게).
 *  나머지(관중석 · 전광판 · 줄)는 three.js 로 직접 만든다.
 */
import { THREE, canvasTex, glow, mergeGeos, placed, Trail, Sparks, Crowd } from '../shared/stage.js';
import { blobTex } from '../shared/people.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const ASSET = new URL('../assets/', import.meta.url).href;
const TL = new THREE.TextureLoader();
function tex(name, o = {}) {
  const t = TL.load(ASSET + name);
  if (o.srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (o.rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(o.rep[0], o.rep[1]); }
  t.anisotropy = o.aniso || 4;
  return t;
}
const std = (o) => new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.85, metalness: 0 }, o));
const UPV = new THREE.Vector3(0, 1, 0);

/* 세계 자리로 UV 만들기(면 방향마다 두 축) — 합친 상자 도형에 재질 결을 고르게 입힌다 */
function worldUV(g, k) {
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const u = ay >= ax && ay >= az ? x : ax >= az ? z : x, v = ay >= ax && ay >= az ? z : y;
    uv[i * 2] = u * k; uv[i * 2 + 1] = v * k;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
}
/* 위치 · 법선 · UV · 색을 함께 합치기(mergeGeos 는 UV 를 버린다) */
function mergeFull(list) {
  let n = 0; const parts = list.map(it => { const g0 = it.g || it, g = g0.index ? g0.toNonIndexed() : g0; n += g.attributes.position.count; return { g, color: it.color }; });
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2), K = new Float32Array(n * 3), c = new THREE.Color(); let o = 0;
  for (const { g, color } of parts) {
    const k = g.attributes.position.count; P.set(g.attributes.position.array, o * 3);
    if (g.attributes.normal) N.set(g.attributes.normal.array, o * 3); if (g.attributes.uv) U.set(g.attributes.uv.array, o * 2);
    if (g.attributes.color) K.set(g.attributes.color.array, o * 3); else { c.set(color == null ? 0xffffff : color); for (let i = 0; i < k; i++) { K[(o + i) * 3] = c.r; K[(o + i) * 3 + 1] = c.g; K[(o + i) * 3 + 2] = c.b; } }
    o += k;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3)); out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(U, 2)); out.setAttribute('color', new THREE.BufferAttribute(K, 3));
  return out;
}
/* a → b 막대(관 · 줄) */
function rod(a, b, r, seg = 6) {
  const A = new THREE.Vector3().fromArray(a), B = new THREE.Vector3().fromArray(b), d = B.clone().sub(A), L = d.length();
  const g = new THREE.CylinderGeometry(r, r, L, seg, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UPV, d.divideScalar(L))); g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  return g;
}
/* a → b 들보(네모 단면 h × w · 위쪽은 하늘 쪽) */
function beam(a, b, h, w) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz), hl = Math.hypot(dx, dz);
  const g = new THREE.BoxGeometry(L, h, w);
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.atan2(-dz, dx), Math.atan2(dy, hl), 'YZX')), new THREE.Vector3(1, 1, 1)));
  return g;
}
/* 격자 철탑(다리 넷 + 빗장) */
function lattice(out, x, z, h, w0, w1, seg) {
  const K = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const at = (k, y) => { const w = (w0 + (w1 - w0) * y / h) / 2; return [x + K[k][0] * w, y, z + K[k][1] * w]; };
  for (let k = 0; k < 4; k++) out.push(rod(at(k, 0), at(k, h), 0.07, 6));
  for (let i = 0; i < seg; i++) {
    const y0 = i * h / seg, y1 = (i + 1) * h / seg;
    for (let k = 0; k < 4; k++) { out.push(rod(at(k, y0), at((k + 1) % 4, y1), 0.025, 4)); out.push(rod(at(k, y1), at((k + 1) % 4, y1), 0.03, 4)); }
  }
}
/* 관중석 플라스틱 의자(원점 = 앉는 판 가운데 아래 바닥 · 얼굴 쪽 +z) */
function chairGeo() {
  return mergeGeos([
    placed(new THREE.BoxGeometry(0.44, 0.045, 0.4), 0, 0.43, 0.02, -0.06),
    placed(new THREE.BoxGeometry(0.44, 0.36, 0.035), 0, 0.68, -0.2, -0.16),
    placed(new THREE.BoxGeometry(0.06, 0.4, 0.06), 0, 0.2, -0.08),
    placed(new THREE.BoxGeometry(0.32, 0.03, 0.28), 0, 0.015, -0.08),
  ]);
}
/* 천막 한 칸: 들보 둘(바깥 끝 o0 · o1, 안쪽 끝 i0 · i1) 사이로 처진 천 */
function membrane(o0, i0, o1, i1, sag, nu = 6, nv = 10) {
  const pos = [], uv = [], idx = [], a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, t = j / nv;
    a.copy(o0).lerp(i0, u); b.copy(o1).lerp(i1, u); a.lerp(b, t);
    a.y -= sag * Math.sin(Math.PI * t) * (0.45 + 0.55 * u);
    pos.push(a.x, a.y, a.z); uv.push(a.x / 1.7, a.z / 1.7);
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const p = j * (nu + 1) + i, q = p + nu + 1; idx.push(p, q, p + 1, p + 1, q, q + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
/* 파라솔: 살 8개 사이로 살짝 처진 천(두 색 번갈아) + 아래 테 + 살 + 기둥 */
function parasol(fabric, metal, x, z, h, r, colA, colB) {
  const NP = 8, NA = 5, NR = 4;
  for (let p = 0; p < NP; p++) {
    const pos = [], uv = [], idx = [];
    for (let j = 0; j <= NR; j++) for (let i = 0; i <= NA; i++) {
      const t = j / NR, s = i / NA, th = (p + s) / NP * Math.PI * 2, mid = Math.sin(Math.PI * s);
      const rr = r * t * (1 - 0.05 * mid), y = h - 0.42 * Math.pow(t, 1.25) - 0.05 * mid * t;
      pos.push(x + Math.sin(th) * rr, y, z + Math.cos(th) * rr); uv.push(s * 1.5, t * 2.2);
    }
    for (let j = 0; j < NR; j++) for (let i = 0; i < NA; i++) { const a = j * (NA + 1) + i, b = a + NA + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    fabric.push({ g, color: p % 2 ? colB : colA });
    // 아래 테(늘어진 천 띠)
    const th0 = p / NP * Math.PI * 2, th1 = (p + 1) / NP * Math.PI * 2, rr = r * 0.995, yb = h - 0.42;
    const vg = new THREE.BufferGeometry(), V = [], VU = [];
    for (let i = 0; i <= NA; i++) { const s = i / NA, th = th0 + (th1 - th0) * s, mid = Math.sin(Math.PI * s), rx = rr * (1 - 0.05 * mid); const yy = yb - 0.05 * mid; V.push(x + Math.sin(th) * rx, yy, z + Math.cos(th) * rx, x + Math.sin(th) * rx, yy - 0.1 - 0.03 * mid, z + Math.cos(th) * rx); VU.push(s, 0, s, 1); }
    const vi = []; for (let i = 0; i < NA; i++) { const a = i * 2; vi.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    vg.setAttribute('position', new THREE.Float32BufferAttribute(V, 3)); vg.setAttribute('uv', new THREE.Float32BufferAttribute(VU, 2)); vg.setIndex(vi); vg.computeVertexNormals();
    fabric.push({ g: vg, color: p % 2 ? colA : colB });
    metal.push(rod([x, h - 0.75, z], [x + Math.sin(th0) * r * 0.97, h - 0.44, z + Math.cos(th0) * r * 0.97], 0.012, 4));
  }
  metal.push(rod([x, 0, z], [x, h + 0.08, z], 0.028, 8));
  metal.push(placed(new THREE.CylinderGeometry(0.26, 0.3, 0.08, 16), x, 0.04, z));
}

/* 하늘 HDRI: 해(가장 밝은 점)를 찾아 원하는 방위로 돌린 뒤 둘레 빛 · 배경으로 쓴다 */
function loadSky(renderer, scene, sun, want = -2.25) {
  return new Promise(res => {
    new RGBELoader().setDataType(THREE.FloatType).load(ASSET + 'env/sky_1k.hdr', t => {
      const { width: W, height: H, data } = t.image;
      let best = -1, bi = 0;
      for (let i = 0; i < W * H; i++) { const l = data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]; if (l > best) { best = l; bi = i; } }
      const bx = bi % W, by = Math.floor(bi / W);
      // 방위 돌리기: 해가 경기장 기준 want 방위(라디안)에 오게 열을 민다
      const lon = (bx + 0.5) / W * Math.PI * 2 - Math.PI, shift = Math.round(((want - lon) / (Math.PI * 2)) * W);
      const out = new Float32Array(data.length);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const s = ((x - shift) % W + W) % W, si = (y * W + s) * 4, di = (y * W + x) * 4; out[di] = data[si]; out[di + 1] = data[si + 1]; out[di + 2] = data[si + 2]; out[di + 3] = 1; }
      const dt = new THREE.DataTexture(out, W, H, THREE.RGBAFormat, THREE.FloatType); dt.mapping = THREE.EquirectangularReflectionMapping; dt.flipY = true;
      dt.colorSpace = THREE.LinearSRGBColorSpace; dt.magFilter = THREE.LinearFilter; dt.minFilter = THREE.LinearFilter; dt.needsUpdate = true;
      const lat = (0.5 - (by + 0.5) / H) * Math.PI;                 // 첫 줄 = 위
      const lon2 = want;
      sun.position.set(Math.cos(lat) * Math.cos(lon2), Math.sin(lat), Math.cos(lat) * Math.sin(lon2)).multiplyScalar(40);
      const pm = new THREE.PMREMGenerator(renderer); const env = pm.fromEquirectangular(dt).texture; pm.dispose();
      scene.environment = env; scene.background = dt; scene.backgroundIntensity = 1.0;
      res({ sunLat: lat, env });
    }, undefined, () => res(null));
  });
}

function courtTex(c, aniso, grass) {
  const W = 20, D = 40, PX = 51.2;
  return canvasTex(1024, 2048, (g, w, h) => {
    const X = x => (x + W / 2) * PX, Z = z => (z + D / 2) * PX;
    if (grass) {
      // 잔디 코트: 깎은 줄무늬(밝고 어두운 띠)
      for (let i = 0; i < 20; i++) { g.fillStyle = i % 2 ? '#5fae4a' : '#6dbd55'; g.fillRect(0, i * h / 20, w, h / 20 + 1); }
      const wear = g.createRadialGradient(w / 2, Z(c.halfLen), 10, w / 2, Z(c.halfLen), 260); wear.addColorStop(0, 'rgba(190,170,110,.55)'); wear.addColorStop(1, 'rgba(190,170,110,0)'); g.fillStyle = wear; g.fillRect(0, 0, w, h);
      const wear2 = g.createRadialGradient(w / 2, Z(-c.halfLen), 10, w / 2, Z(-c.halfLen), 260); wear2.addColorStop(0, 'rgba(190,170,110,.55)'); wear2.addColorStop(1, 'rgba(190,170,110,0)'); g.fillStyle = wear2; g.fillRect(0, 0, w, h);
    } else {
    // 둘레(초록) — 가운데가 살짝 밝다
    const gr = g.createRadialGradient(w / 2, h / 2, 100, w / 2, h / 2, h * 0.62); gr.addColorStop(0, '#34b374'); gr.addColorStop(1, '#218a55'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    // 코트(파랑)
    const bl = g.createLinearGradient(0, Z(-c.halfLen), 0, Z(c.halfLen)); bl.addColorStop(0, '#2f6fe0'); bl.addColorStop(0.5, '#3b82f0'); bl.addColorStop(1, '#2a63d2');
    g.fillStyle = bl; g.fillRect(X(-c.halfWidDouble), Z(-c.halfLen), c.halfWidDouble * 2 * PX, c.halfLen * 2 * PX);
    }
    // 둘레에 큰 글자(장식)
    g.save(); g.fillStyle = 'rgba(255,255,255,.2)'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '400 118px "Black Han Sans","Jua",sans-serif';
    g.fillText('흔들흔들 컵', w / 2, Z(-c.halfLen - 3.3)); g.restore();      // 건너편 끝줄 뒤에만(우리 쪽은 카메라 바로 아래라 글자가 잘려 보인다)
    // 줄
    g.strokeStyle = '#ffffff'; g.lineWidth = 3.4; g.lineCap = 'square';
    const line = (x0, z0, x1, z1) => { g.beginPath(); g.moveTo(X(x0), Z(z0)); g.lineTo(X(x1), Z(z1)); g.stroke(); };
    for (const s of [-1, 1]) { line(-c.halfWidDouble, s * c.halfLen, c.halfWidDouble, s * c.halfLen); line(s * c.halfWidDouble, -c.halfLen, s * c.halfWidDouble, c.halfLen); line(s * c.halfWid, -c.halfLen, s * c.halfWid, c.halfLen); line(-c.halfWid, s * c.serviceLine, c.halfWid, s * c.serviceLine); line(0, s * c.halfLen, 0, s * (c.halfLen - 0.25)); }
    line(0, -c.serviceLine, 0, c.serviceLine);
    // 살짝 얼룩(코트 결)
    for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.035})`; g.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 26, 1.5); }
  }, { aniso });
}
function netTex() {
  return canvasTex(256, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h); g.fillStyle = 'rgba(18,24,40,.38)'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(10,14,26,.75)'; g.lineWidth = 1.2; for (let x = 0; x <= w; x += 8) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } for (let y = 0; y <= h; y += 8) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, 7);
  }, { repeat: true, aniso: 4 });
}
function bannerTex() {
  return canvasTex(2048, 128, (g, w, h) => {
    const cols = ['#ff3b6e', '#ffd23f', '#27c46b', '#2f8bff', '#8a5cff', '#ff8a3c'], words = ['흔들흔들 컵', '나이스 샷!', '파이팅!', '★ ★ ★', '신나게 휘둘러요', '우리 가족 최고'];
    const n = 8, bw = w / n;
    for (let i = 0; i < n; i++) {
      g.fillStyle = cols[i % cols.length]; g.fillRect(i * bw, 0, bw, h);
      g.fillStyle = 'rgba(255,255,255,.16)'; g.beginPath(); g.moveTo(i * bw, h); g.lineTo(i * bw + bw * 0.35, 0); g.lineTo(i * bw + bw * 0.55, 0); g.lineTo(i * bw + bw * 0.2, h); g.fill();
      g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '400 62px "Black Han Sans","Jua",sans-serif'; g.fillText(words[i % words.length], i * bw + bw / 2, h / 2 + 4, bw - 24);
    }
  }, { repeat: true, aniso: 8 });
}
function cloudTex() {
  return canvasTex(256, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    for (let i = 0; i < 9; i++) { const x = 40 + Math.random() * (w - 80), y = 50 + Math.random() * 40, r = 24 + Math.random() * 30; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(0.6, 'rgba(255,255,255,.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill(); }
  });
}
/* 전광판: 점수와 한마디 */
function makeBoard() {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 384;
  const g = cv.getContext('2d'), tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const st = { a: '우리 팀', b: '컴퓨터', pa: '0', pb: '0', ga: 0, gb: 0, msg: '', ca: '#ff4d5e', cb: '#8a5cff', showGames: false };
  const draw = () => {
    g.fillStyle = '#0b1030'; g.fillRect(0, 0, 1024, 384);
    g.fillStyle = 'rgba(255,255,255,.06)'; for (let y = 0; y < 384; y += 8) g.fillRect(0, y, 1024, 2);
    g.textBaseline = 'middle';
    if (st.msg) { g.textAlign = 'center'; g.shadowColor = '#ffe14a'; g.shadowBlur = 34; g.fillStyle = '#ffe14a'; let fs = 190; g.font = '400 ' + fs + 'px "Black Han Sans","Jua",sans-serif'; const tw = g.measureText(st.msg).width; if (tw > 940) { fs = Math.floor(fs * 940 / tw); g.font = '400 ' + fs + 'px "Black Han Sans","Jua",sans-serif'; } g.fillText(st.msg, 512, 200); g.shadowBlur = 0; tex.needsUpdate = true; return; }
    const row = (y, name, col, pts, games) => {
      g.fillStyle = col; g.fillRect(40, y - 62, 18, 124);
      g.textAlign = 'left'; g.fillStyle = '#ffffff'; g.font = '400 96px "Jua",sans-serif'; g.fillText(name, 84, y + 4, 520);
      g.textAlign = 'center'; g.shadowColor = '#ffe14a'; g.shadowBlur = 22; g.fillStyle = '#ffe14a'; g.font = '400 132px "Black Han Sans",sans-serif'; g.fillText(pts, 880, y + 6); g.shadowBlur = 0;
      if (st.showGames) { g.fillStyle = '#9fd0ff'; g.font = '400 104px "Black Han Sans",sans-serif'; g.fillText(String(games), 690, y + 6); }
    };
    row(112, st.a, st.ca, st.pa, st.ga); row(280, st.b, st.cb, st.pb, st.gb);
    g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(40, 194, 944, 3);
    tex.needsUpdate = true;
  };
  return { tex, st, set(o) { let ch = false; for (const k in o) if (st[k] !== o[k]) { st[k] = o[k]; ch = true; } if (ch) draw(); }, redraw: draw };
}

export function buildCourt(stage, sp, o = {}) {
  const c = sp.court, renderer = stage.renderer, aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x8fd0ff);
  const camera = new THREE.PerspectiveCamera(36, 1.44, 0.2, 400);
  const C = { scene, camera, time: 0, pulse: 0, crowds: [] };

  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const hemi = C.hemi = new THREE.HemisphereLight(0xdff1ff, 0x5aa070, 1.25); scene.add(hemi);
  const sun = C.sun = new THREE.DirectionalLight(0xfff1d8, 2.6); sun.position.set(-18, 30, 22); scene.add(sun); scene.add(sun.target);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3;
  const scam = sun.shadow.camera; scam.left = -15; scam.right = 15; scam.top = 24; scam.bottom = -24; scam.near = 1; scam.far = 120; scam.updateProjectionMatrix();
  /* 그림자 품질: 0·1 = 2048 · 2 = 1024 · 3 = 끔 */
  C.setShadow = q => { const on = q < 3, size = q <= 1 ? 2048 : 1024; renderer.shadowMap.enabled = on; sun.castShadow = on; if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } } scene.traverse(m => { if (m.material) m.material.needsUpdate = true; }); };
  C.ready = loadSky(renderer, scene, sun, 2.25).then(r => { if (r) { hemi.intensity = 0.35; C.skyOk = true; for (const cl of C.clouds || []) cl.m.visible = false; if (C.skyDome) C.skyDome.visible = false; } return r; });

  /* 하늘(HDRI 를 못 받았을 때 쓰는 그림): 위는 짙은 파랑, 지평선은 밝게 + 해 */
  {
    const sky = C.skyDome = new THREE.Mesh(new THREE.SphereGeometry(300, 24, 12), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: {},
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vP;
        void main(){ float h = clamp(vP.y, -0.1, 1.0); vec3 top = vec3(0.08, 0.36, 0.95), mid = vec3(0.22, 0.58, 1.0), low = vec3(0.5, 0.78, 1.0);
          vec3 col = mix(low, mid, smoothstep(0.0, 0.16, h)); col = mix(col, top, smoothstep(0.14, 0.8, h));
          vec3 sd = normalize(vec3(-0.42, 0.55, -0.72)); float s = max(dot(normalize(vP), sd), 0.0); col += vec3(1.0, 0.9, 0.6) * (pow(s, 180.0) * 2.6 + pow(s, 12.0) * 0.28);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` }));
    sky.renderOrder = -10; scene.add(sky);
    const ct = cloudTex(); C.clouds = [];
    for (let i = 0; i < 12; i++) {
      const sp2 = new THREE.Sprite(new THREE.SpriteMaterial({ map: ct, transparent: true, opacity: 0.92, depthWrite: false, fog: false }));
      const a = rnd(-1.25, 1.25), d = rnd(110, 190); sp2.position.set(Math.sin(a) * d, rnd(16, 60), -Math.cos(a) * d); const s = rnd(40, 80); sp2.scale.set(s, s * 0.5, 1);
      scene.add(sp2); C.clouds.push({ m: sp2, v: rnd(0.4, 1.1) });
    }
    // 비행선
    const blimp = C.blimp = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), std({ color: 0xffffff })); hull.scale.set(7.5, 2.4, 2.4); blimp.add(hull);
    const band = new THREE.Mesh(new THREE.SphereGeometry(1.005, 20, 6, 0, Math.PI * 2, Math.PI * 0.38, Math.PI * 0.24), std({ color: 0xff3b6e })); band.scale.set(7.5, 2.4, 2.4); blimp.add(band);
    const fin = new THREE.Mesh(mergeGeos([placed(new THREE.BoxGeometry(2.0, 2.6, 0.12), -6.4, 0, 0), placed(new THREE.BoxGeometry(2.0, 0.12, 2.6), -6.4, 0, 0), placed(new THREE.BoxGeometry(2.2, 0.7, 0.9), 0.2, -2.5, 0)]), std({ color: 0x2f8bff })); blimp.add(fin);
    blimp.position.set(-40, 30, -120); scene.add(blimp);
  }

  /* 바닥 · 코트 — 잔디(둘레) + 하드 코트(아크릴 칠 위 고운 모래 결) 또는 잔디 코트 */
  {
    const grassC = tex('tex/grass_c.jpg', { srgb: true, rep: [70, 70], aniso }), grassN = tex('tex/grass_n.jpg', { rep: [70, 70], aniso });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), std({ map: grassC, normalMap: grassN, normalScale: new THREE.Vector2(0.8, 0.8), color: 0x9fd89a, roughness: 0.95 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02; ground.receiveShadow = true; scene.add(ground);
    const courtN = tex('tex/court_n.jpg', { rep: [26, 52], aniso }), courtR = tex('tex/court_r.jpg', { rep: [26, 52], aniso });
    const courtMat = C.courtMat = std({ map: courtTex(c, aniso), normalMap: courtN, normalScale: new THREE.Vector2(0.55, 0.55), roughnessMap: courtR, roughness: 0.82 });
    const court = C.courtMesh = new THREE.Mesh(new THREE.PlaneGeometry(20, 40), courtMat); court.rotation.x = -Math.PI / 2; court.receiveShadow = true; scene.add(court);
    /* 잔디 코트로 바꾸기(메뉴) */
    const grassCourtMap = courtTex(c, aniso, true);
    const hardMap = courtMat.map;
    C.setSurface = kind => {
      const grass = kind === 'grass';
      courtMat.map = grass ? grassCourtMap : hardMap; courtMat.normalMap = grass ? grassN : courtN; courtMat.roughnessMap = grass ? null : courtR;
      courtMat.roughness = grass ? 0.95 : 0.82; courtMat.normalScale.setScalar(grass ? 0.9 : 0.55); courtMat.needsUpdate = true;
    };
  }
  /* 네트 — 그물 재질(ambientCG Net004A · 구멍은 알파) + 흰 띠 · 기둥 */
  {
    const g = new THREE.PlaneGeometry(c.netHalf * 2, 1, 16, 1), p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), top = p.getY(i) > 0, y = top ? 0.914 + 0.156 * Math.pow(x / c.netHalf, 2) : 0.02; p.setY(i, y); uv.setY(i, y / 0.12); uv.setX(i, (x + c.netHalf) / 0.12); }
    const nt = tex('tex/net.png', { aniso: 8 }); nt.wrapS = nt.wrapT = THREE.RepeatWrapping;
    const net = new THREE.Mesh(g, std({ map: nt, color: 0x2a3142, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.8 })); net.renderOrder = 2; scene.add(net);
    net.castShadow = true; net.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: nt, alphaTest: 0.35 });
    const band = []; for (let i = 0; i < 24; i++) { const x0 = -c.netHalf + i / 24 * c.netHalf * 2, x1 = -c.netHalf + (i + 1) / 24 * c.netHalf * 2, xm = (x0 + x1) / 2, y = 0.914 + 0.156 * Math.pow(xm / c.netHalf, 2); band.push(placed(new THREE.BoxGeometry(x1 - x0 + 0.01, 0.07, 0.03), xm, y - 0.03, 0)); }
    const bandM = new THREE.Mesh(mergeGeos(band), std({ color: 0xffffff, roughness: 0.6 })); bandM.castShadow = true; scene.add(bandM);
    const posts = mergeGeos([placed(new THREE.CylinderGeometry(0.05, 0.06, 1.12, 12), -c.netHalf, 0.56, 0), placed(new THREE.CylinderGeometry(0.05, 0.06, 1.12, 12), c.netHalf, 0.56, 0)]);
    const pm = new THREE.Mesh(posts, std({ color: 0x1c2a44, metalness: 0.6, roughness: 0.35 })); pm.castShadow = true; scene.add(pm);
  }
  /* 관중석(3판): 콘크리트 계단(ambientCG Concrete034) · 줄마다 플라스틱 의자 · 통로 계단 + 손잡이 · 계단 끝 노란 띠
   *  · 앞 벽 광고판(빛을 받는 판 + 살짝 스스로 빛남) · 뒤 벽 · 강철 지붕(기둥 · 들보 · 당김줄) + 천막(Fabric030 결)
   *  관중(사람)은 index.html 이 선수 모형을 받은 뒤 crowd.js 로 앉힌다(C.seats). 못 받으면 옛 관중(shared Crowd). */
  {
    const IX = 11.2, IZ = 19.5, ROWS = 6, DEP = 0.95, RISE = 0.55, WALL = 1.25, LEN = IZ * 2 + 8, ZC = -3;
    const AISLE_Z = [-13.4, -1.6, 10.2], AISLE_X = [-5.6, 5.6], AW = 0.62;           // 통로 가운데 · 반폭
    const conc = [], trim = [], seats = [], rails = [];
    const stepTop = r => WALL + r * RISE;
    for (let r = 0; r < ROWS; r++) {
      const y = stepTop(r), off = r * DEP;
      for (const s of [-1, 1]) conc.push(placed(new THREE.BoxGeometry(DEP, y, LEN), s * (IX + off + DEP / 2), y / 2, ZC));
      conc.push(placed(new THREE.BoxGeometry(IX * 2 + (r + 1) * DEP * 2 + 0.02, y, DEP), 0, y / 2, -(IZ + off + DEP / 2)));
      // 계단 끝 노란 띠(줄마다 앞 모서리)
      if (r > 0) { for (const s of [-1, 1]) trim.push({ g: placed(new THREE.BoxGeometry(0.05, 0.012, LEN), s * (IX + off + 0.025), y + 0.006, ZC), color: 0xffc928 }); trim.push({ g: placed(new THREE.BoxGeometry(IX * 2 + off * 2, 0.012, 0.05), 0, y + 0.006, -(IZ + off + 0.025)), color: 0xffc928 }); }
      // 통로 반 계단
      if (r < ROWS - 1) {
        for (const az of AISLE_Z) for (const s of [-1, 1]) conc.push(placed(new THREE.BoxGeometry(DEP / 2, RISE / 2, AW * 2 - 0.1), s * (IX + off + DEP * 0.75), y + RISE / 4, az));
        for (const ax of AISLE_X) conc.push(placed(new THREE.BoxGeometry(AW * 2 - 0.1, RISE / 2, DEP / 2), ax, y + RISE / 4, -(IZ + off + DEP * 0.75)));
      }
      // 자리: 사람 발 자리(root) = 줄 앞 모서리에서 0.42 · 의자는 그 뒤 0.28
      const SP = 0.62;
      for (let z = -IZ + 0.3; z < 17.6; z += SP) { if (AISLE_Z.some(a => Math.abs(z - a) < AW)) continue; for (const s of [-1, 1]) seats.push({ x: s * (IX + off + 0.42), y, z, ry: -s * Math.PI / 2, s: rnd(0.93, 1.06), row: r, side: s }); }
      for (let x = -IX - off + 0.4; x <= IX + off - 0.4; x += SP) { if (AISLE_X.some(a => Math.abs(x - a) < AW)) continue; seats.push({ x, y, z: -(IZ + off + 0.42), ry: 0, s: rnd(0.93, 1.06), row: r, side: 0 }); }
    }
    // 뒤 벽(맨 윗줄 뒤) · 손잡이
    const backX = IX + ROWS * DEP, top = stepTop(ROWS - 1);
    for (const s of [-1, 1]) conc.push(placed(new THREE.BoxGeometry(0.22, top + 1.05, LEN), s * (backX + 0.11), (top + 1.05) / 2, ZC));
    conc.push(placed(new THREE.BoxGeometry(backX * 2 + 0.44, top + 1.05, 0.22), 0, (top + 1.05) / 2, -(IZ + ROWS * DEP + 0.11)));
    const railY = 0.95;
    for (const az of AISLE_Z) for (const s of [-1, 1]) {
      const x0 = s * (IX + 0.3), x1 = s * (backX - 0.3), y0 = stepTop(0) + railY, y1 = top + railY, L = Math.hypot(x1 - x0, y1 - y0);
      rails.push(placed(new THREE.CylinderGeometry(0.022, 0.022, L, 8), (x0 + x1) / 2, (y0 + y1) / 2, az, 0, 0, Math.atan2(x1 - x0, y1 - y0) * -1));
      for (let r = 0; r < ROWS; r++) rails.push(placed(new THREE.CylinderGeometry(0.018, 0.018, railY, 6), s * (IX + r * DEP + 0.45), stepTop(r) + railY / 2, az));
    }
    for (const ax of AISLE_X) {
      const z0 = -(IZ + 0.3), z1 = -(IZ + ROWS * DEP - 0.3), y0 = stepTop(0) + railY, y1 = top + railY, L = Math.hypot(z1 - z0, y1 - y0);
      rails.push(placed(new THREE.CylinderGeometry(0.022, 0.022, L, 8), ax, (y0 + y1) / 2, (z0 + z1) / 2, Math.atan2(z1 - z0, y1 - y0), 0, 0));
      for (let r = 0; r < ROWS; r++) rails.push(placed(new THREE.CylinderGeometry(0.018, 0.018, railY, 6), ax, stepTop(r) + railY / 2, -(IZ + r * DEP + 0.45)));
    }
    // 앞 벽 위 덮개(푹신한 띠)
    for (const s of [-1, 1]) trim.push({ g: placed(new THREE.BoxGeometry(0.26, 0.09, LEN), s * (IX + 0.08), WALL + 0.045, ZC), color: 0x1b2a52 });
    trim.push({ g: placed(new THREE.BoxGeometry(IX * 2, 0.09, 0.26), 0, WALL + 0.045, -(IZ + 0.08)), color: 0x1b2a52 });
    const cc = tex('tex/concrete_c.jpg', { srgb: true, aniso }), cn = tex('tex/concrete_n.jpg', { aniso });
    for (const t of [cc, cn]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    const concMat = std({ map: cc, normalMap: cn, normalScale: new THREE.Vector2(0.8, 0.8), color: 0xeef1f5, roughness: 0.93 });
    const stands = new THREE.Mesh(worldUV(mergeGeos(conc), 1 / 2.6), concMat); scene.add(stands);
    scene.add(new THREE.Mesh(mergeGeos(trim), std({ vertexColors: true, roughness: 0.6 })));
    scene.add(new THREE.Mesh(mergeGeos(rails), std({ color: 0xc9ced6, metalness: 0.85, roughness: 0.3 })));
    // 의자(줄마다 · 빈자리 12%): 사람이 앉은 자리는 사람 그림이 의자 앞에 그려진다
    {
      const cg = chairGeo(), n = seats.length;
      const chairs = new THREE.InstancedMesh(cg, std({ roughness: 0.42, metalness: 0.0 }), n);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), col = new THREE.Color();
      const SEAT = [0x1f5fbf, 0x2a6fd6, 0x1b54a8];
      seats.forEach((s, i) => {
        s.empty = Math.random() < (s.row >= ROWS - 1 ? 0.2 : 0.1);
        q.setFromAxisAngle(UPV, s.ry); v.set(-Math.sin(s.ry) * 0.28, 0, -Math.cos(s.ry) * 0.28).add(new THREE.Vector3(s.x, s.y, s.z));
        chairs.setMatrixAt(i, m4.compose(v, q, one));
        chairs.setColorAt(i, col.set(SEAT[(s.row + (Math.abs(Math.round(s.z * 0.2 + s.x * 0.2)) % 2)) % 3]));
      });
      chairs.instanceMatrix.needsUpdate = true; chairs.instanceColor.needsUpdate = true; scene.add(chairs);
    }
    C.seats = seats;
    // 앞 벽 광고판: 글은 그대로 · 빛을 받고(MeshStandard) 살짝 스스로 빛난다(LED 판)
    const bt = bannerTex();
    const mkBanner = (w, rep) => { const t = bt.clone(); t.needsUpdate = true; t.repeat.set(rep, 1); return new THREE.Mesh(new THREE.PlaneGeometry(w, WALL - 0.12), new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.32, roughness: 0.5, metalness: 0 })); };
    const bL = mkBanner(LEN, 2.2); bL.rotation.y = Math.PI / 2; bL.position.set(-IX + 0.01, (WALL - 0.12) / 2 + 0.03, ZC); scene.add(bL);
    const bR = mkBanner(LEN, 2.2); bR.rotation.y = -Math.PI / 2; bR.position.set(IX - 0.01, (WALL - 0.12) / 2 + 0.03, ZC); scene.add(bR);
    const bF = mkBanner(IX * 2, 1.1); bF.position.set(0, (WALL - 0.12) / 2 + 0.03, -IZ + 0.01); scene.add(bF);
    // 철망 펜스(ambientCG Fence007A · 구멍은 알파): 건너편 끝줄 뒤 · 양옆 앞쪽 모서리
    {
      const FH = 2.4, ft = tex('tex/fence.png', { aniso: 8 }); ft.wrapS = ft.wrapT = THREE.RepeatWrapping;
      const fm = std({ map: ft, color: 0x9aa7b8, metalness: 0.5, roughness: 0.45, alphaTest: 0.4, side: THREE.DoubleSide });
      const mkF = (w, x, z, ry) => { const g = new THREE.PlaneGeometry(w, FH); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 1.2, uv.getY(i) * FH / 1.2); const m = new THREE.Mesh(g, fm); m.position.set(x, WALL + FH / 2, z); m.rotation.y = ry; m.renderOrder = 1; scene.add(m); return m; };
      mkF(IX * 2, 0, -IZ + 0.05, 0);
      const fp = []; for (let x = -IX; x <= IX + 0.01; x += IX / 4) fp.push(placed(new THREE.CylinderGeometry(0.04, 0.04, FH + 0.1, 8), x, WALL + FH / 2, -IZ + 0.05));
      fp.push(placed(new THREE.CylinderGeometry(0.035, 0.035, IX * 2, 8), 0, WALL + FH, -IZ + 0.05, 0, 0, Math.PI / 2));
      scene.add(new THREE.Mesh(mergeGeos(fp), std({ color: 0x5a6678, metalness: 0.6, roughness: 0.4 })));
    }
    // 지붕(3판): 흰 강철 기둥 · 외팔 들보 · 기둥 위 돛대 + 당김줄 · 들보 사이로 처진 천막(Fabric030 결) · 앞뒤 가장자리 들보
    const topY = WALL + ROWS * RISE + 2.3, BX = backX + 0.35, steel = [], cloth = [], edge = [], flags = [];
    const BAY = [0xff5c84, 0xf4f2ec, 0x3f8ff0, 0xf4f2ec, 0xffd34f, 0xf4f2ec], FC = [0xff3b6e, 0xffd23f, 0x27c46b, 0x2f8bff];
    const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
    const flag = (x, y, z, color) => {            // 돛대 끝 세모 깃발(+z 쪽으로 날림 · aWave = 돛대에서 끝까지 0 → 1)
      const g = new THREE.PlaneGeometry(1.4, 0.8, 8, 1), p = g.attributes.position, w = new Float32Array(p.count);
      for (let i = 0; i < p.count; i++) { const u = (p.getX(i) + 0.7) / 1.4; w[i] = u; p.setXYZ(i, x, y - 0.4 + p.getY(i) * (1 - u * 0.92), z + u * 1.4); }
      g.setAttribute('aWave', new THREE.BufferAttribute(w, 1)); g.computeVertexNormals(); flags.push({ g, color });
    };
    for (const s of [-1, 1]) {
      const Z = [-19, -13, -7, -1, 5, 11, 17], O = Z.map(z => V3(s * BX, topY, z)), I = Z.map(z => V3(s * (IX - 0.2), topY + 0.55, z));
      Z.forEach((z, k) => {
        steel.push(placed(new THREE.CylinderGeometry(0.13, 0.15, topY + 0.1, 12), s * BX, (topY + 0.1) / 2, z));
        steel.push(beam(O[k].toArray(), I[k].toArray(), 0.3, 0.16));
        const mt = [s * BX, topY + 2.2, z]; steel.push(rod([s * BX, topY, z], mt, 0.07, 8)); edge.push(rod(mt, O[k].clone().lerp(I[k], 0.68).toArray(), 0.02, 4));
        if (k % 2 === 0) flag(s * BX, topY + 2.15, z + 0.08, FC[(k / 2 + (s > 0 ? 1 : 0)) % 4]);
        if (k < Z.length - 1) cloth.push({ g: membrane(O[k], I[k], O[k + 1], I[k + 1], 0.34), color: BAY[(k + (s > 0 ? 3 : 0)) % BAY.length] });
      });
      steel.push(beam(O[0].toArray(), O[O.length - 1].toArray(), 0.22, 0.14)); edge.push(beam(I[0].clone().setY(I[0].y - 0.06).toArray(), I[I.length - 1].clone().setY(I[0].y - 0.06).toArray(), 0.22, 0.12));
    }
    {
      const zo = -(IZ + ROWS * DEP + 0.35), zi = -(IZ + 0.4), X = [0, 1, 2, 3, 4, 5, 6].map(k => -BX + k * BX / 3), O = X.map(x => V3(x, topY, zo)), I = X.map(x => V3(x, topY + 0.3, zi));
      X.forEach((x, k) => {
        steel.push(placed(new THREE.CylinderGeometry(0.13, 0.15, topY + 0.1, 12), x, (topY + 0.1) / 2, zo));
        steel.push(beam(O[k].toArray(), I[k].toArray(), 0.34, 0.16));
        if (k < X.length - 1) cloth.push({ g: membrane(O[k], I[k], O[k + 1], I[k + 1], 0.3), color: BAY[(k + 1) % BAY.length] });
      });
      steel.push(beam(O[0].toArray(), O[O.length - 1].toArray(), 0.22, 0.14)); edge.push(beam(I[0].clone().setY(I[0].y - 0.06).toArray(), I[I.length - 1].clone().setY(I[0].y - 0.06).toArray(), 0.22, 0.12));
    }
    const cnv = tex('tex/canvas_n.jpg', { aniso }); cnv.wrapS = cnv.wrapT = THREE.RepeatWrapping;
    scene.add(new THREE.Mesh(mergeFull(cloth), std({ vertexColors: true, normalMap: cnv, normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.88, side: THREE.DoubleSide })));
    scene.add(new THREE.Mesh(mergeGeos(steel), std({ color: 0xeef1f5, metalness: 0.55, roughness: 0.38 })));
    scene.add(new THREE.Mesh(mergeGeos(edge), std({ color: 0x1b2a52, metalness: 0.6, roughness: 0.35 })));
    {
      const fm = std({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.75 });
      const FU = C.flagU = { uTime: { value: 0 } };
      fm.onBeforeCompile = sh => { sh.uniforms.uTime = FU.uTime; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aWave; uniform float uTime;').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.x += sin(aWave * 5.5 - uTime * 5.0 + position.z * 0.6) * 0.1 * aWave; transformed.y += sin(aWave * 4.0 - uTime * 3.7) * 0.03 * aWave;'); };
      fm.customProgramCacheKey = () => 'tennis-flag';
      const gs = flags.map(f => { const g = f.g.toNonIndexed(); const c = new THREE.Color(f.color), n = g.attributes.position.count, K = new Float32Array(n * 3); for (let i = 0; i < n; i++) K.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(K, 3)); return g; });
      let n = 0; for (const g of gs) n += g.attributes.position.count;
      const fg = new THREE.BufferGeometry(); for (const [k, sz] of [['position', 3], ['normal', 3], ['color', 3], ['aWave', 1]]) { const A = new Float32Array(n * sz); let o = 0; for (const g of gs) { A.set(g.attributes[k].array, o); o += g.attributes[k].array.length; } fg.setAttribute(k, new THREE.BufferAttribute(A, sz)); }
      const fl = new THREE.Mesh(fg, fm); fl.frustumCulled = false; scene.add(fl);
    }
    // 전광판(뒤쪽 가운데 위): 화면은 스스로 빛나는 판 · 틀은 금속 · 다리는 철골
    const board = C.board = makeBoard(), BY = topY + 3.1, BZ = -(IZ + ROWS * DEP + 1.2);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(10.6, 3.98), new THREE.MeshBasicMaterial({ map: board.tex, color: new THREE.Color(1.35, 1.35, 1.35) }));
    scr.position.set(0, BY, BZ); scr.rotation.x = 0.12; scene.add(scr);
    const fr = [placed(new THREE.BoxGeometry(11.3, 4.6, 0.5), 0, BY, BZ - 0.3, 0.12), placed(new THREE.BoxGeometry(11.5, 0.12, 0.9), 0, BY + 2.32, BZ - 0.05, 0.12)];
    for (const lx of [-4.2, 4.2]) { fr.push(placed(new THREE.BoxGeometry(0.4, BY - 1.6, 0.4), lx, (BY - 1.6) / 2, BZ - 0.55)); for (let y = 1.2; y < BY - 2.2; y += 1.6) fr.push(rod([lx - 0.2, y, BZ - 0.55], [lx + 0.2, y + 1.5, BZ - 0.55], 0.03, 4)); }
    fr.push(placed(new THREE.BoxGeometry(8.8, 0.25, 0.3), 0, BY - 2.6, BZ - 0.55));
    scene.add(new THREE.Mesh(mergeGeos(fr), std({ color: 0x1c2a55, metalness: 0.55, roughness: 0.4 })));
    // 조명탑 넷: 격자 철탑 + 조명틀(등 8개 · 경기장 쪽으로 기울임)
    const tower = [], house = [], lampF = [];
    for (const [x, z] of [[-BX - 1.6, -IZ - ROWS * DEP - 1.5], [BX + 1.6, -IZ - ROWS * DEP - 1.5], [-BX - 1.6, 6], [BX + 1.6, 6]]) {
      const H = 16.2; lattice(tower, x, z, H, 1.3, 0.5, 9);
      const M = new THREE.Matrix4().compose(V3(x, H + 0.75, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.32, Math.atan2(-x, -z + 1), 0, 'YXZ')), V3(1, 1, 1));
      const hp = [new THREE.BoxGeometry(3.6, 0.1, 0.1).translate(0, 0.95, -0.12), new THREE.BoxGeometry(3.6, 0.1, 0.1).translate(0, -0.95, -0.12), new THREE.BoxGeometry(0.1, 2.0, 0.1).translate(-1.8, 0, -0.12), new THREE.BoxGeometry(0.1, 2.0, 0.1).translate(1.8, 0, -0.12), new THREE.BoxGeometry(0.12, 1.4, 0.12).translate(0, -1.2, -0.2)];
      for (let i = 0; i < 8; i++) { const lx = ((i % 4) - 1.5) * 0.82, ly = i < 4 ? 0.45 : -0.45; hp.push(new THREE.BoxGeometry(0.66, 0.6, 0.36).translate(lx, ly, 0)); lampF.push(new THREE.PlaneGeometry(0.54, 0.48).translate(lx, ly, 0.185).applyMatrix4(M)); }
      for (const g of hp) house.push(g.applyMatrix4(M));
    }
    scene.add(new THREE.Mesh(mergeGeos(tower), std({ color: 0xc9d0da, metalness: 0.6, roughness: 0.4 })));
    scene.add(new THREE.Mesh(mergeGeos(house), std({ color: 0x3a4250, metalness: 0.5, roughness: 0.45 })));
    scene.add(new THREE.Mesh(mergeGeos(lampF), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfffbe8).multiplyScalar(2.2) })));
  }
  /* 심판 의자(3판): 칠한 쇠관 다리 · 사다리 · 발판 · 앉는 판 · 등받이 · 팔걸이 + 위에 파라솔
   *  선수 쉬는 자리: 쇠틀 의자 둘 + 작은 탁자 · 아이스박스 · 수건 + 파라솔 */
  {
    const ux = -c.netHalf - 1.3, tube = [], board = [], fabric = [], metal = [];
    const legs = [[-0.32, -0.34], [0.32, -0.34], [-0.32, 0.34], [0.32, 0.34]];
    for (const [dx, dz] of legs) tube.push(rod([ux + dx * 1.15, 0, dz * 1.15], [ux + dx, 1.88, dz], 0.032, 8));
    for (const y of [0.55, 1.15]) { tube.push(rod([ux - 0.33, y, -0.35], [ux + 0.33, y, -0.35], 0.022, 6)); tube.push(rod([ux - 0.33, y, 0.35], [ux + 0.33, y, 0.35], 0.022, 6)); tube.push(rod([ux - 0.33, y, -0.35], [ux - 0.33, y, 0.35], 0.022, 6)); }
    for (let i = 0; i < 5; i++) tube.push(rod([ux + 0.37 + i * 0.03, 0.3 + i * 0.3, -0.25], [ux + 0.37 + i * 0.03, 0.3 + i * 0.3, 0.25], 0.02, 6));      // 사다리 발판(앞쪽)
    for (const dz of [-0.25, 0.25]) tube.push(rod([ux + 0.37, 0, dz], [ux + 0.52, 1.46, dz], 0.022, 6));
    board.push(placed(new THREE.BoxGeometry(0.42, 0.05, 0.66), ux + 0.5, 1.44, 0));        // 발판
    board.push(placed(new THREE.BoxGeometry(0.56, 0.06, 0.6), ux, 1.91, 0));              // 앉는 판
    board.push(placed(new THREE.BoxGeometry(0.06, 0.5, 0.6), ux - 0.27, 2.2, 0, 0, 0, 0.12));    // 등받이
    for (const dz of [-0.31, 0.31]) { board.push(placed(new THREE.BoxGeometry(0.46, 0.05, 0.06), ux + 0.02, 2.17, dz)); tube.push(rod([ux + 0.2, 1.94, dz], [ux + 0.2, 2.15, dz], 0.015, 4)); }
    scene.add(new THREE.Mesh(mergeGeos(tube), std({ color: 0x1d5a42, metalness: 0.45, roughness: 0.42 })));
    scene.add(new THREE.Mesh(mergeGeos(board), std({ color: 0x24406e, roughness: 0.55 })));
    C.umpireSeat = { x: ux + 0.28, y: 1.46, z: 0, ry: Math.PI / 2 };
    // 파라솔: 심판(높게) · 선수 쉬는 자리 둘
    parasol(fabric, metal, ux - 0.55, 0, 3.55, 1.15, 0xffd23f, 0xf6f4ee);
    parasol(fabric, metal, c.netHalf + 2.55, 3.2, 2.5, 1.25, 0xff3b6e, 0xf6f4ee);
    parasol(fabric, metal, c.netHalf + 2.55, -3.2, 2.5, 1.25, 0x2f8bff, 0xf6f4ee);
    const cnv = tex('tex/canvas_n.jpg', { aniso }); cnv.wrapS = cnv.wrapT = THREE.RepeatWrapping;
    scene.add(new THREE.Mesh(mergeFull(fabric), std({ vertexColors: true, normalMap: cnv, normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.85, side: THREE.DoubleSide })));
    // 선수 의자 · 탁자 · 아이스박스 · 수건
    const pc = [], seatC = [];
    for (const z of [3.2, -3.2]) for (const dz of [-0.45, 0.45]) {
      const x = c.netHalf + 2.15, zz = z + dz;
      for (const [a, b] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) metal.push(rod([x + a, 0, zz + b], [x + a, 0.44, zz + b], 0.014, 5));
      metal.push(rod([x + 0.2, 0.44, zz - 0.2], [x + 0.26, 0.92, zz - 0.2], 0.014, 5)); metal.push(rod([x + 0.2, 0.44, zz + 0.2], [x + 0.26, 0.92, zz + 0.2], 0.014, 5));
      seatC.push({ g: placed(new THREE.BoxGeometry(0.44, 0.06, 0.44), x, 0.46, zz), color: 0x1b2a52 });
      seatC.push({ g: placed(new THREE.BoxGeometry(0.05, 0.4, 0.44), x + 0.24, 0.72, zz, 0, 0, 0.12), color: 0x1b2a52 });
    }
    for (const z of [3.2, -3.2]) {
      const x = c.netHalf + 2.15;
      pc.push({ g: placed(new THREE.BoxGeometry(0.42, 0.36, 0.52), x - 0.05, 0.18, z + 1.15), color: 0x2f8bff }); pc.push({ g: placed(new THREE.BoxGeometry(0.44, 0.05, 0.54), x - 0.05, 0.385, z + 1.15), color: 0xf2f5fb });
      pc.push({ g: placed(new THREE.CylinderGeometry(0.26, 0.26, 0.03, 20), x - 0.05, 0.62, z - 1.05), color: 0xf2f5fb }); metal.push(rod([x - 0.05, 0, z - 1.05], [x - 0.05, 0.61, z - 1.05], 0.02, 6));
      pc.push({ g: placed(new THREE.BoxGeometry(0.3, 0.025, 0.42), x - 0.02, 0.505, z - 0.45, 0, 0, 0.0), color: 0xffd23f });
      for (let i = 0; i < 3; i++) pc.push({ g: placed(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 10), x - 0.1 + i * 0.06, 0.745, z - 1.05), color: [0x27c46b, 0x6fc8ff, 0xf2f5fb][i] });
    }
    scene.add(new THREE.Mesh(mergeGeos(seatC.concat(pc)), std({ vertexColors: true, roughness: 0.6 })));
    scene.add(new THREE.Mesh(mergeGeos(metal), std({ color: 0xdfe3ea, metalness: 0.7, roughness: 0.32 })));
    /* 관중을 붙이는 자리: index.html 이 선수 모형을 받은 뒤 부른다 */
    C.setCrowd = (crowd, ump) => { if (crowd) { scene.add(crowd.group); C.crowds.push(crowd); C.crowd3 = crowd; } if (ump) { scene.add(ump.group); C.umpire = ump; } };
    C.useOldCrowd = () => {
      const old = new Crowd(C.seats.filter(s => !s.empty).map(s => ({ x: s.x, y: s.y, z: s.z, ry: s.ry, s: s.s })), { lite: true, every: 2 }); scene.add(old.group); C.crowds.push(old);
      const u = new Crowd([{ x: ux - 0.05, y: 1.95, z: 0, ry: Math.PI / 2, s: 1.05 }]); scene.add(u.group); C.crowds.push(u);
    };
  }

  /* 공 · 그림자 · 꼬리 · 효과 */
  const ballTex = canvasTex(128, 64, (g, w, h) => { g.fillStyle = '#d8ff3a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#ffffff'; g.lineWidth = 5; g.beginPath(); for (let x = 0; x <= w; x += 2) g.lineTo(x, h / 2 + Math.sin(x / w * Math.PI * 4) * h * 0.26); g.stroke(); });
  const ball = C.ball = new THREE.Mesh(new THREE.SphereGeometry(sp.ball.r * 1.35, 20, 14), std({ map: ballTex, emissive: 0x5a7a00, emissiveIntensity: 0.9, roughness: 0.7 })); ball.castShadow = true; scene.add(ball);
  const sg = new THREE.PlaneGeometry(1, 1); sg.rotateX(-Math.PI / 2);
  C.ballShadow = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ map: blobTex(), transparent: true, depthWrite: false })); C.ballShadow.position.y = 0.014; C.ballShadow.renderOrder = -1; scene.add(C.ballShadow);
  C.ballGlow = glow(0xeaff70, 0.9, 0); scene.add(C.ballGlow);
  C.trail = new Trail({ n: 26, width: 0.11, color: 0xf2ff8a, gain: 0.9 }); scene.add(C.trail.mesh);
  C.sparks = new Sparks(220, { size: 0.2 }); scene.add(C.sparks.points);
  /* 칠 때를 알려 주는 동그라미: 안쪽(과녁) + 바깥쪽(줄어드는 고리) */
  const ringG = new THREE.RingGeometry(0.86, 1.0, 40); ringG.rotateX(-Math.PI / 2);
  const mkRing = () => { const m = new THREE.Mesh(ringG, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })); m.position.y = 0.03; m.renderOrder = 1; scene.add(m); return m; };
  C.ringIn = mkRing(); C.ringOut = mkRing();
  /* 튄 자리 먼지 고리 · 맞는 순간 번쩍 고리 */
  C.puffs = [];
  for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(ringG, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false })); m.position.y = 0.02; m.visible = false; scene.add(m); C.puffs.push({ m, t: 1, dur: 0.4, s0: 0.2, s1: 0.9 }); }
  C.puff = (x, y, z, o = {}) => { const p = C.puffs.find(q => q.t >= 1) || C.puffs[0]; p.t = 0; p.dur = o.dur || 0.4; p.s0 = o.s0 || 0.15; p.s1 = o.s1 || 0.85; p.m.position.set(x, y, z); p.m.material.color.set(o.color == null ? 0xffffff : o.color); p.m.material.blending = o.add ? THREE.AdditiveBlending : THREE.NormalBlending; p.a = o.a || 0.7; p.m.rotation.set(o.up ? Math.PI / 2 : 0, 0, 0); p.m.visible = true; };

  const _v = new THREE.Vector3();
  C.update = (dt, fx = 1) => {
    C.time += dt; C.pulse = Math.max(0, C.pulse - dt * 0.8);
    for (const cl of C.clouds) { cl.m.position.x += cl.v * dt; if (cl.m.position.x > 200) cl.m.position.x = -200; }
    C.blimp.position.x += dt * 1.6; if (C.blimp.position.x > 150) C.blimp.position.x = -150;
    C.blimp.position.y = 30 + Math.sin(C.time * 0.3) * 1.5;
    if (fx > 0.2) for (const cr of C.crowds) cr.update(dt, fx);
    if (C.umpire) C.umpire.update(dt, C.ball.position);
    if (C.flagU) C.flagU.uTime.value = C.time;
    C.sparks.update(dt);
    for (const p of C.puffs) { if (p.t >= 1) { p.m.visible = false; continue; } p.t += dt / p.dur; const k = Math.min(1, p.t); p.m.scale.setScalar(p.s0 + (p.s1 - p.s0) * (1 - (1 - k) * (1 - k))); p.m.material.opacity = p.a * (1 - k); }
  };
  C.cheer = (a = 1) => { C.pulse = Math.max(C.pulse, a); for (const cr of C.crowds) cr.cheer(a); };
  /* 긴 랠리 술렁임(0~1) · 품질 단계 · 가까운 3D 관중 다시 고르기(시험용) */
  C.excite = e => { if (C.crowd3) C.crowd3.setExcite(e); };
  C.setCrowdQuality = (q, fx) => { for (const cr of C.crowds) { if (cr.setQuality) cr.setQuality(q); else cr.every = fx > 0.5 ? 2 : 5; } };
  C.crowdLod = (cam, force) => { if (C.crowd3) C.crowd3.lod(cam || camera, force); };
  return C;
}
