/* tennis/body.js — 사람 모형 손질(불러올 때 한 번)
 *
 *  1) 보통 체형: Quaternius 몸은 근육질(슈퍼히어로)이라, 뼈마다 살을 뼈 쪽으로 조금 당겨 보통 체형으로 만든다.
 *     뼈 · 뼈 무게 · 움직임은 그대로라 모든 동작이 그대로 맞는다(꼭짓점 자리만 바뀜).
 *  2) 입은 옷: 몸 표면에서 옷 부분(셔츠 · 반바지 · 긴바지)만 떼어 근육 결을 펴고(Taubin 다듬기) 몸에서 띄운 «껍데기»를 만든다.
 *     같은 뼈 · 같은 무게로 묶어 몸과 함께 움직인다 → 몸에 칠한 옷이 아니라 입은 옷처럼 보인다.
 *     셔츠 아랫단은 반바지 위로 조금 내려오고, 목 · 소매 끝에는 다른 색 띠(aTrim)를 둔다.
 */
import { THREE } from '../shared/stage.js';

/* 뼈 → 다음 뼈(살을 당길 축) · 몸통은 수평으로만 당긴다(키는 그대로) */
const NEXT = { pelvis: 'spine_01', spine_01: 'spine_02', spine_02: 'spine_03', spine_03: 'neck_01', neck_01: 'Head',
  clavicle_l: 'upperarm_l', upperarm_l: 'lowerarm_l', lowerarm_l: 'hand_l', clavicle_r: 'upperarm_r', upperarm_r: 'lowerarm_r', lowerarm_r: 'hand_r',
  thigh_l: 'calf_l', calf_l: 'foot_l', thigh_r: 'calf_r', calf_r: 'foot_r' };
const FLAT = { pelvis: 1, spine_01: 1, spine_02: 1, spine_03: 1, neck_01: 1 };        // 몸통: 수평으로만
const LINE = { clavicle_l: 1, clavicle_r: 1 };                                         // 빗장뼈: 끝없는 축
/* 남은 살 비율(1 = 그대로) */
const SLIM = {
  m: { pelvis: 0.95, spine_01: 0.9, spine_02: 0.86, spine_03: 0.84, neck_01: 0.8, clavicle: 0.8, upperarm: 0.78, lowerarm: 0.84, thigh: 0.88, calf: 0.9 },
  f: { pelvis: 0.97, spine_01: 0.94, spine_02: 0.92, spine_03: 0.93, neck_01: 0.88, clavicle: 0.88, upperarm: 0.86, lowerarm: 0.9, thigh: 0.92, calf: 0.93 },
};
const slimOf = (tbl, name) => tbl[name] || tbl[name.replace(/_[lr]$/, '')] || 1;

/* 옷 갈래: 뼈 이름 → 0 살 · 1 셔츠 · 2 아래옷 · 3 신발 */
export const CLOTH = { pelvis: 2, thigh_l: 2, thigh_r: 2, spine_01: 1, spine_02: 1, spine_03: 1, clavicle_l: 1, clavicle_r: 1, upperarm_l: 1, upperarm_r: 1, foot_l: 3, foot_r: 3, ball_l: 3, ball_r: 3, ball_leaf_l: 3, ball_leaf_r: 3 };
const PANTS = Object.assign({}, CLOTH, { calf_l: 2, calf_r: 2 });
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function bodyMeshOf(root) { let m = null; root.traverse(o => { if (!m && o.isSkinnedMesh && o.geometry.attributes.position.count > 5000) m = o; }); return m; }

/* 같은 자리 꼭짓점(UV 이음매에서 갈라진 것)을 하나로 묶는다 */
function weld(pos) {
  const n = pos.count, id = new Int32Array(n), map = new Map(); let k = 0;
  for (let i = 0; i < n; i++) {
    const key = Math.round(pos.getX(i) * 1e4) + ',' + Math.round(pos.getY(i) * 1e4) + ',' + Math.round(pos.getZ(i) * 1e4);
    let c = map.get(key); if (c === undefined) { c = k++; map.set(key, c); } id[i] = c;
  }
  return { id, count: k };
}

/* ── 보통 체형으로 ── */
function slimGeometry(mesh, kind) {
  const g = mesh.geometry.clone(), pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const bones = mesh.skeleton.bones, tbl = SLIM[kind] || SLIM.m;
  const J = bones.map((b, i) => new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().copy(mesh.skeleton.boneInverses[i]).invert().premultiply(mesh.bindMatrixInverse)));
  const byName = {}; bones.forEach((b, i) => { byName[b.name] = i; });
  const seg = bones.map((b, i) => { const nx = NEXT[b.name]; if (!nx || byName[nx] == null) return null; return { a: J[i], b: J[byName[nx]], k: slimOf(tbl, b.name), flat: !!FLAT[b.name], line: !!LINE[b.name] }; });
  const p = new THREE.Vector3(), d = new THREE.Vector3(), q = new THREE.Vector3(), off = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i); off.set(0, 0, 0);
    for (let j = 0; j < 4; j++) {
      const w = sw.getComponent(i, j); if (w <= 0) continue;
      const s = seg[si.getComponent(i, j)]; if (!s || s.k >= 1) continue;
      d.subVectors(s.b, s.a); const L2 = d.lengthSq(); if (L2 < 1e-8) continue;
      let t = q.subVectors(p, s.a).dot(d) / L2;
      if (!s.flat && !s.line) t = Math.min(1.05, Math.max(-0.05, t));
      q.copy(s.a).addScaledVector(d, t).sub(p);          // p → 축 위 가장 가까운 점
      if (s.flat) q.y = 0;
      off.addScaledVector(q, w * (1 - s.k));
    }
    pos.setXYZ(i, p.x + off.x, p.y + off.y, p.z + off.z);
  }
  pos.needsUpdate = true; g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

/* 꼭짓점마다 옷 갈래 무게(살 · 셔츠 · 아래옷 · 신발) — player.js 셰이더와 같은 규칙 */
function catWeights(g, bones, map, sleeve) {
  const n = g.attributes.position.count, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, pos = g.attributes.position, out = new Float32Array(n * 4);
  const cat = bones.map(b => map[b.name] || 0), lim = 0.25 + 0.3 * sleeve;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 4; j++) out[i * 4 + cat[si.getComponent(i, j)]] += sw.getComponent(i, j);
    if (Math.abs(pos.getX(i)) > lim) { out[i * 4] += out[i * 4 + 1]; out[i * 4 + 1] = 0; }
  }
  return out;
}

/* ── 옷 껍데기 ──
 *  o: { pick(i) → 0~1(그 꼭짓점이 옷인 정도), offset(m), hem(꼭짓점 → 아랫단이면 {down, out, axis}) , trim(꼭짓점 → 띠가 될 가장자리인가) } */
function shellGeometry(g, W, o) {
  const pos = g.attributes.position, idx = g.index.array, nF = idx.length / 3, n = pos.count;
  const { id, count } = W;
  // 고른 면
  let faces = [];
  for (let f = 0; f < nF; f++) { const a = idx[f * 3], b = idx[f * 3 + 1], c = idx[f * 3 + 2]; if ((o.pick(a) + o.pick(b) + o.pick(c)) / 3 > 0.5) faces.push(a, b, c); }
  // 톱니의 이 떼기: 가장자리 변이 둘 이상인 면(가장자리에 혼자 튀어나온 세모)을 뺀다 — 3번까지
  for (let pass = 0; pass < 3; pass++) {
    const cnt = new Map(), key = (x, y) => (x < y ? x * 1e6 + y : y * 1e6 + x);
    for (let f = 0; f < faces.length; f += 3) { const a = id[faces[f]], b = id[faces[f + 1]], c = id[faces[f + 2]]; for (const k of [key(a, b), key(b, c), key(c, a)]) cnt.set(k, (cnt.get(k) || 0) + 1); }
    const keep = []; let cut = 0;
    for (let f = 0; f < faces.length; f += 3) {
      const a = id[faces[f]], b = id[faces[f + 1]], c = id[faces[f + 2]];
      const open = (cnt.get(key(a, b)) === 1) + (cnt.get(key(b, c)) === 1) + (cnt.get(key(c, a)) === 1);
      if (open >= 2) cut++; else keep.push(faces[f], faces[f + 1], faces[f + 2]);
    }
    faces = keep; if (!cut) break;
  }
  // 묶은 꼭짓점 자리 · 이웃
  const P = new Float32Array(count * 3), seen = new Uint8Array(count);
  for (let i = 0; i < n; i++) { const c = id[i]; if (seen[c]) continue; seen[c] = 1; P[c * 3] = pos.getX(i); P[c * 3 + 1] = pos.getY(i); P[c * 3 + 2] = pos.getZ(i); }
  const nb = Array.from({ length: count }, () => []);
  const link = (x, y) => { if (!nb[x].includes(y)) nb[x].push(y); };
  for (let f = 0; f < nF; f++) { const a = id[idx[f * 3]], b = id[idx[f * 3 + 1]], c = id[idx[f * 3 + 2]]; link(a, b); link(b, a); link(b, c); link(c, b); link(a, c); link(c, a); }
  const active = new Uint8Array(count), act = [];
  for (const v of faces) { const c = id[v]; if (!active[c]) { active[c] = 1; act.push(c); } }
  // 가장자리(고른 면 가운데 한 면에만 붙은 변)
  const edgeN = new Map(), ek = (x, y) => (x < y ? x * 1e6 + y : y * 1e6 + x);
  for (let f = 0; f < faces.length; f += 3) { const a = id[faces[f]], b = id[faces[f + 1]], c = id[faces[f + 2]]; for (const [x, y] of [[a, b], [b, c], [c, a]]) { const k = ek(x, y); edgeN.set(k, (edgeN.get(k) || 0) + 1); } }
  const border = new Uint8Array(count);
  for (const [k, cnt] of edgeN) if (cnt === 1) { border[Math.floor(k / 1e6)] = 1; border[k % 1e6] = 1; }
  // 근육 결 펴기(Taubin: 줄어들지 않게 λ · μ 번갈아) — 옷 가장자리는 덜
  const tmp = new Float32Array(P.length);
  for (let it = 0; it < (o.iters || 12) * 2; it++) {
    const f = it % 2 ? -0.58 : 0.55; tmp.set(P);
    for (const v of act) {
      const N = nb[v]; if (!N.length) continue;
      let x = 0, y = 0, z = 0; for (const u of N) { x += P[u * 3]; y += P[u * 3 + 1]; z += P[u * 3 + 2]; }
      const k = 1 / N.length, ff = border[v] ? f * 0.5 : f;
      tmp[v * 3] = P[v * 3] + ff * (x * k - P[v * 3]); tmp[v * 3 + 1] = P[v * 3 + 1] + ff * (y * k - P[v * 3 + 1]); tmp[v * 3 + 2] = P[v * 3 + 2] + ff * (z * k - P[v * 3 + 2]);
    }
    P.set(tmp);
  }
  // 가장자리 줄 펴기: 면을 골라 생긴 톱니를 없앤다(가장자리 꼭짓점을 옆 가장자리 꼭짓점 둘 쪽으로)
  const bn = new Map(), addB = (a, b) => { let L = bn.get(a); if (!L) bn.set(a, (L = [])); L.push(b); };
  for (const [k, cnt] of edgeN) if (cnt === 1) { const a = Math.floor(k / 1e6), b = k % 1e6; addB(a, b); addB(b, a); }
  for (let it = 0; it < 14; it++) {
    tmp.set(P);
    for (const [v, L] of bn) if (L.length === 2) { const [a, b] = L; for (let c = 0; c < 3; c++) tmp[v * 3 + c] = 0.4 * P[v * 3 + c] + 0.3 * (P[a * 3 + c] + P[b * 3 + c]); }
    P.set(tmp);
  }
  // 아랫단 고르게: 같은 단(o.flat 이 같은 이름을 주는 가장자리)의 높이를 하나로 맞추고, 바로 안쪽 꼭짓점을 살살 펴서 접힘이 없게
  if (o.flat) {
    const sum = new Map(), key = new Map();
    for (const [v] of bn) { const k = o.flat(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); if (k == null) continue; key.set(v, k); const s = sum.get(k) || [0, 0]; s[0] += P[v * 3 + 1]; s[1]++; sum.set(k, s); }
    for (const [v, k] of key) { const s = sum.get(k); P[v * 3 + 1] = s[0] / s[1]; }
    for (let it = 0; it < 6; it++) {
      tmp.set(P);
      for (const v of act) {
        if (border[v]) continue; const N = nb[v]; let near = false; for (const u of N) if (key.has(u)) { near = true; break; } if (!near) continue;
        let x = 0, y = 0, z = 0; for (const u of N) { x += P[u * 3]; y += P[u * 3 + 1]; z += P[u * 3 + 2]; } const k = 1 / N.length;
        tmp[v * 3] = 0.5 * P[v * 3] + 0.5 * x * k; tmp[v * 3 + 1] = 0.5 * P[v * 3 + 1] + 0.5 * y * k; tmp[v * 3 + 2] = 0.5 * P[v * 3 + 2] + 0.5 * z * k;
      }
      P.set(tmp);
    }
  }
  // 고른 면으로 부드러운 법선
  const Nn = new Float32Array(count * 3), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3();
  for (let f = 0; f < faces.length; f += 3) {
    const a = id[faces[f]], b = id[faces[f + 1]], c = id[faces[f + 2]];
    e1.set(P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]); e2.set(P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]); fn.crossVectors(e1, e2);
    for (const v of [a, b, c]) { Nn[v * 3] += fn.x; Nn[v * 3 + 1] += fn.y; Nn[v * 3 + 2] += fn.z; }
  }
  for (const v of act) { const l = Math.hypot(Nn[v * 3], Nn[v * 3 + 1], Nn[v * 3 + 2]) || 1; Nn[v * 3] /= l; Nn[v * 3 + 1] /= l; Nn[v * 3 + 2] /= l; }
  // 가장자리에서 몇 칸(띠 · 아랫단 퍼짐)
  const hop = new Int8Array(count).fill(9), qu = [];
  for (const v of act) if (border[v]) { hop[v] = 0; qu.push(v); }
  for (let h = 0; h < qu.length; h++) { const v = qu[h]; if (hop[v] >= 3) continue; for (const u of nb[v]) if (active[u] && hop[u] > hop[v] + 1) { hop[u] = hop[v] + 1; qu.push(u); } }
  // 가장 가까운 가장자리 꼭짓점이 어느 쪽인가(아랫단 · 목 · 소매)
  const src = new Int32Array(count).fill(-1); for (const v of act) if (border[v]) src[v] = v;
  for (const v of qu) for (const u of nb[v]) if (active[u] && src[u] < 0 && hop[u] === hop[v] + 1) src[u] = src[v];
  // 띄우기 + 아랫단
  const out = new Float32Array(count * 3), trim = new Float32Array(count), hv = new THREE.Vector3();
  for (const v of act) {
    let x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    const off = typeof o.offset === 'function' ? o.offset(x, y, z) : o.offset;
    x += Nn[v * 3] * off; y += Nn[v * 3 + 1] * off; z += Nn[v * 3 + 2] * off;
    const s = src[v];
    if (s >= 0 && hop[v] <= 2) {
      const sy = P[s * 3 + 1], hm = o.hem ? o.hem(P[s * 3], sy, P[s * 3 + 2], hv) : null;
      const k = [1, 0.5, 0.18][hop[v]];
      if (hm) { x += hv.x * hm.out * k; z += hv.z * hm.out * k; y -= hm.down * k; }
      if (o.trim && o.trim(P[s * 3], sy, P[s * 3 + 2])) {      // 띠: 가장자리에서 1.3cm 안쪽까지(거리로 · 톱니 없이)
        const dd = Math.hypot(P[v * 3] - P[s * 3], P[v * 3 + 1] - sy, P[v * 3 + 2] - P[s * 3 + 2]);
        trim[v] = 1 - smooth(0.011, 0.02, dd);
      }
    }
    out[v * 3] = x; out[v * 3 + 1] = y; out[v * 3 + 2] = z;
  }
  // 새 도형(원래 꼭짓점 번호 기준 · UV · 뼈 무게는 그대로 복사)
  const remap = new Int32Array(n).fill(-1); let m = 0;
  for (const v of faces) if (remap[v] < 0) remap[v] = m++;
  const copyAttr = (a) => { const arr = new a.array.constructor(m * a.itemSize); for (let i = 0; i < n; i++) { const r = remap[i]; if (r < 0) continue; for (let c = 0; c < a.itemSize; c++) arr[r * a.itemSize + c] = a.array[i * a.itemSize + c]; } return new THREE.BufferAttribute(arr, a.itemSize, a.normalized); };
  const sg = new THREE.BufferGeometry();
  const P2 = new Float32Array(m * 3), N2 = new Float32Array(m * 3), T2 = new Float32Array(m);
  for (let i = 0; i < n; i++) { const r = remap[i]; if (r < 0) continue; const c = id[i]; P2.set(out.subarray(c * 3, c * 3 + 3), r * 3); N2.set(Nn.subarray(c * 3, c * 3 + 3), r * 3); T2[r] = o.sole ? 1 - smooth(o.sole - 0.006, o.sole + 0.002, out[c * 3 + 1]) : trim[c]; }
  sg.setAttribute('position', new THREE.BufferAttribute(P2, 3)); sg.setAttribute('normal', new THREE.BufferAttribute(N2, 3));
  sg.setAttribute('uv', copyAttr(g.attributes.uv)); sg.setAttribute('skinIndex', copyAttr(g.attributes.skinIndex)); sg.setAttribute('skinWeight', copyAttr(g.attributes.skinWeight));
  sg.setAttribute('aTrim', new THREE.BufferAttribute(T2, 1));
  const I2 = new Uint32Array(faces.length); for (let i = 0; i < faces.length; i++) I2[i] = remap[faces[i]];
  sg.setIndex(new THREE.BufferAttribute(I2, 1)); sg.computeBoundingBox(); sg.computeBoundingSphere();
  return sg;
}

/* 몸 하나(m · f)에 대한 손질 결과를 한 번만 만들어 둔다: { geo(보통 체형 몸), shell(kind, sleeve) } */
export function prepBody(cast, kind) {
  cast.prep = cast.prep || {};
  if (cast.prep[kind]) return cast.prep[kind];
  const mesh = bodyMeshOf(cast.bodies[kind]); mesh.updateMatrixWorld(true);
  const geo = slimGeometry(mesh, kind), W = weld(geo.attributes.position), bones = mesh.skeleton.bones;
  const cache = {};
  const pos = geo.attributes.position;
  const P = {
    geo,
    /* kind: 'shirt' | 'shorts' | 'pants' · sleeve 0(짧음)~1 */
    shell(what, sleeve = 0.3) {
      const key = what + ':' + (what === 'shirt' ? sleeve.toFixed(2) : '');
      if (cache[key]) return cache[key];
      let o;
      if (what === 'shirt') {
        const cw = catWeights(geo, bones, CLOTH, sleeve);
        o = { pick: i => smooth(0.42, 0.58, cw[i * 4 + 1]), offset: 0.012, iters: 14,
          hem: (x, y, z, out) => (y < 1.2 ? (out.set(x, 0, z - 0.02).normalize(), { down: 0.065, out: 0.02 }) : null),
          trim: (x, y) => y > 1.2, flat: (x, y) => (y < 1.2 ? 'w' : null) };
      } else if (what === 'shoes') {
        // 신발: 발가락 모양이 보이지 않게 많이 펴고 · 바닥은 거의 그대로(땅에 묻히지 않게) · 발목 단은 고르게
        const cw = catWeights(geo, bones, CLOTH, 0);
        o = { pick: i => Math.max(smooth(0.42, 0.58, cw[i * 4 + 3]), 1 - smooth(0.11, 0.125, pos.getY(i))), offset: (x, y) => (y < 0.012 ? 0.002 : 0.011), iters: 34,
          flat: (x, y) => (y > 0.05 ? (x > 0 ? 'l' : 'r') : null), trim: null, sole: 0.03 };
      } else {
        const pants = what === 'pants', cw = catWeights(geo, bones, pants ? PANTS : CLOTH, 0);
        const low = pants ? 0.13 : 0.7;
        // 허리 쪽은 셔츠 밑으로 들어가게 얇게(셔츠 아랫단이 위에 덮인다)
        o = { pick: i => smooth(0.42, 0.58, cw[i * 4 + 2]) * smooth(low - 0.01, low + 0.005, pos.getY(i)), offset: (x, y) => (pants ? 0.011 : 0.013) - 0.009 * smooth(0.86, 0.97, y), iters: 12,
          hem: (x, y, z, out) => (y < (pants ? 0.3 : 0.8) ? (out.set(x - Math.sign(x) * 0.09, 0, z - 0.01).normalize(), { down: pants ? 0.0 : 0.012, out: pants ? 0.01 : 0.026 }) : null),
          trim: null, flat: (x, y) => (y < (pants ? 0.3 : 0.8) ? (x > 0 ? 'l' : 'r') : null) };
      }
      return (cache[key] = shellGeometry(geo, W, o));
    },
  };
  return (cast.prep[kind] = P);
}

/* 천 결(ambientCG Fabric061 노멀) — 셔츠 · 바지가 같이 쓴다 */
let CLOTH_N = null;
export function clothNormal() {
  if (CLOTH_N) return CLOTH_N;
  CLOTH_N = new THREE.TextureLoader().load(new URL('../assets/tex/cloth_n.jpg', import.meta.url).href);
  CLOTH_N.wrapS = CLOTH_N.wrapT = THREE.RepeatWrapping; CLOTH_N.repeat.set(28, 28); CLOTH_N.anisotropy = 4; CLOTH_N.flipY = false;
  return CLOTH_N;
}
/* 옷 재질: 색 + 띠 색(aTrim) · 천 결 · 거칠게 */
export function clothMaterial(color, trimColor = 0xffffff, o = {}) {
  const U = { uTrim: { value: new THREE.Color(trimColor) } };
  const m = new THREE.MeshStandardMaterial({ color, roughness: o.roughness || 0.9, metalness: 0, normalMap: clothNormal(), normalScale: new THREE.Vector2(0.45, 0.45), side: THREE.DoubleSide });
  m.userData.U = U;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aTrim; varying float vTrim;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvTrim = aTrim;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uTrim; varying float vTrim;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, uTrim, vTrim * 0.92);');
  };
  m.customProgramCacheKey = () => 'tennis-cloth';
  return m;
}
/* 몸에 옷 껍데기 입히기: 몸 메시와 같은 뼈로 묶는다. 돌려줌: [껍데기 메시…] */
export function dressBody(cast, kind, bodyMesh, list) {
  const P = prepBody(cast, kind), out = [];
  bodyMesh.geometry = P.geo;
  for (const it of list) {
    const sm = new THREE.SkinnedMesh(P.shell(it.what, it.sleeve), it.material);
    sm.bind(bodyMesh.skeleton, bodyMesh.bindMatrix);
    sm.castShadow = !!it.shadow; sm.frustumCulled = false; sm.name = 'cloth_' + it.what;
    bodyMesh.parent.add(sm); out.push(sm);
  }
  return out;
}
export { bodyMeshOf };
