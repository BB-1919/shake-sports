/* tennis/player.js — 테니스 선수(3D 사람 모형 · 뼈 · 움직임)
 *
 *  몸 · 머리카락 · 기본 움직임(서 있기 · 뛰기 · 웅크리기 · 춤 · 뛰어오르기)은 Quaternius 의 CC0 자료를 줄여 묶은 것이다
 *  (assets/chars/*.glb · 원본은 README «그림 · 모형 · 소리» 표).
 *  테니스 동작(포핸드 · 백핸드 · 서브/스매시 · 회전 걸기 · 깎아 치기 · 로브 · 기뻐하기 · 아쉬워하기)은 불러올 때
 *  «팔 · 몸통이 향할 방향» 몇 개로부터 뼈 회전을 계산해 AnimationClip 으로 굽는다(bakePoses).
 *
 *  섞는 방법
 *   - 아래쪽(다리 · 엉덩이 높이): AnimationMixer 가 서 있기 ↔ 준비 ↔ 뛰기 ↔ 춤을 crossFade 로 바꾼다.
 *   - 위쪽(몸통 · 팔 · 머리): 테니스 동작 클립을 그 위에 덮어 섞는다(들어올 때 0.05초 · 나갈 때 0.25초).
 *  옷은 따로 모형이 없어서, 뼈에 붙은 무게(skin weight)로 «몸통 = 셔츠 · 엉덩이~허벅지 = 반바지 · 발 = 신발»을 칠한다.
 *  왼손잡이는 모형을 좌우로 뒤집는다(scale.x = -1).
 */
import { THREE } from '../shared/stage.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { CLOTH, dressBody, clothMaterial, bodyMeshOf } from './body.js';

const BASE = new URL('../assets/chars/', import.meta.url).href;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const D2R = Math.PI / 180;

/* 위쪽 몸 — 테니스 동작이 덮어 쓰는 뼈 */
const UPPER = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head', 'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r'];
/* 옷 갈래(뼈 → 0 살 · 1 셔츠 · 2 반바지 · 3 신발)는 body.js 의 CLOTH */

/* ─────────────────────────── 불러오기 ─────────────────────────── */
let CAST = null;
export function loadCast(onProgress) {
  if (CAST) return CAST;
  const L = new GLTFLoader(), tl = new THREE.TextureLoader();
  const tex = (n, srgb) => new Promise(res => tl.load(BASE + n, t => { t.flipY = false; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; res(t); }, undefined, () => res(null)));
  const glb = n => L.loadAsync(BASE + n).then(g => { if (onProgress) onProgress(n); return g; });
  CAST = Promise.all([glb('body_m.glb'), glb('body_f.glb'), glb('hair.glb'), glb('anims.glb'),
    tex('m_light.jpg', 1), tex('m_dark.jpg', 1), tex('m_n.jpg'), tex('f_light.jpg', 1), tex('f_dark.jpg', 1), tex('f_n.jpg'), tex('eye.jpg', 1), tex('hair1.jpg', 1), tex('hair1_n.jpg'), tex('hair2.jpg', 1), tex('hair2_n.jpg')])
    .then(([m, f, hair, an, mL, mD, mN, fL, fD, fN, eye, h1, h1n, h2, h2n]) => {
      const clips = {}; for (const c of an.animations) clips[c.name] = c;
      const hairs = {}; hair.scene.traverse(o => { if (o.isMesh) hairs[o.name] = o; });
      const cast = { bodies: { m: m.scene, f: f.scene }, hairs, clips, tex: { m: { light: mL, dark: mD, n: mN }, f: { light: fL, dark: fD, n: fN }, eye, hair: { MI_Hair_1: [h1, h1n], MI_Hair_2: [h2, h2n] } } };
      cast.poses = bakePoses(cast);
      return cast;
    });
  return CAST;
}

/* ─────────────────────────── 자세 굽기 ───────────────────────────
 *  캐릭터 기준 방향: +Z 앞(얼굴) · +Y 위 · 오른쪽 = -X.  v(오른쪽, 위, 앞) 로 적는다.
 *  자세 = { turn(가슴이 오른쪽으로 돈 각도 °), lean(앞으로 숙임 °), ru/rf(오른 윗팔 · 아랫팔 방향), ra(라켓 끝 방향), rn(라켓 면이 보는 방향),
 *           lu/lf(왼팔), head(머리 돌림 °) }
 */
const v = (r, u, f) => new THREE.Vector3(-r, u, f).normalize();
const P = o => o;
const READY = P({ turn: 8, lean: 14, ru: v(0.3, -0.75, 0.45), rf: v(-0.05, -0.15, 1), ra: v(-0.15, 0.55, 0.8), rn: v(-1, 0.1, 0), lu: v(-0.3, -0.72, 0.45), lf: v(0.35, -0.05, 0.95), head: -6 });
/* 휘두르기 자세: 시각(초) → 자세. contact = 공이 맞는 시각 */
const SW = {
  fore: { contact: 0.26, keys: [
    [0.00, { turn: 78, lean: 12, ru: v(0.55, -0.3, -0.55), rf: v(0.45, 0.1, -0.7), ra: v(0.15, 0.85, -0.45), rn: v(0.2, 0, -1), lu: v(-0.15, -0.2, 0.95), lf: v(-0.35, 0.05, 0.9), head: -55 }],
    [0.15, { turn: 50, lean: 14, ru: v(0.7, -0.5, -0.3), rf: v(0.6, -0.45, 0.2), ra: v(0.3, -0.35, -0.85), rn: v(0.3, -0.2, -1), lu: v(-0.4, -0.4, 0.7), lf: v(-0.3, -0.2, 0.9), head: -40 }],
    [0.26, { turn: 5, lean: 12, ru: v(0.75, -0.4, 0.4), rf: v(0.55, -0.15, 0.8), ra: v(0.88, 0.02, 0.45), rn: v(0, 0.05, 1), lu: v(-0.6, -0.4, 0.4), lf: v(-0.5, -0.4, 0.3), head: -15 }],
    [0.42, { turn: -45, lean: 8, ru: v(0.05, 0.35, 0.94), rf: v(-0.55, 0.6, 0.45), ra: v(-0.45, 0.8, -0.3), rn: v(-0.3, 0.3, 1), lu: v(-0.5, -0.6, -0.2), lf: v(-0.2, -0.6, 0.5), head: 0 }],
    [0.70, { turn: -62, lean: 6, ru: v(-0.25, 0.45, 0.85), rf: v(-0.85, 0.35, -0.15), ra: v(-0.2, 0.35, -0.9), rn: v(-1, 0, 0), lu: v(-0.2, -0.5, 0.6), lf: v(0.4, 0.1, 0.9), head: 10 }],
  ] },
  back: { contact: 0.26, keys: [
    [0.00, { turn: -82, lean: 12, ru: v(-0.6, -0.35, 0.2), rf: v(-0.45, -0.15, -0.55), ra: v(-0.25, 0.75, -0.6), rn: v(-0.3, 0, -1), lu: v(-0.4, -0.55, 0.4), lf: v(-0.55, 0.05, 0.1), head: 55 }],
    [0.15, { turn: -58, lean: 14, ru: v(-0.5, -0.6, 0.25), rf: v(-0.3, -0.6, -0.1), ra: v(-0.4, -0.35, -0.85), rn: v(-0.4, -0.2, -1), lu: v(-0.5, -0.5, 0.1), lf: v(-0.5, -0.3, -0.3), head: 40 }],
    [0.26, { turn: -18, lean: 12, ru: v(-0.55, -0.35, 0.75), rf: v(-0.6, -0.1, 0.78), ra: v(-0.88, 0.04, 0.45), rn: v(0, 0.05, 1), lu: v(-0.55, -0.4, -0.5), lf: v(-0.7, -0.2, -0.5), head: 15 }],
    [0.42, { turn: 12, lean: 8, ru: v(0.3, 0.5, 0.7), rf: v(0.6, 0.6, 0.3), ra: v(0.4, 0.85, -0.2), rn: v(1, 0.2, 0.3), lu: v(-0.65, -0.3, -0.55), lf: v(-0.75, -0.2, -0.45), head: 0 }],
    [0.70, { turn: 20, lean: 6, ru: v(0.5, 0.6, 0.4), rf: v(0.6, 0.75, -0.1), ra: v(0.3, 0.6, -0.7), rn: v(1, 0, 0), lu: v(-0.5, -0.6, -0.2), lf: v(-0.4, -0.5, 0.3), head: -5 }],
  ] },
  smash: { contact: 0.30, keys: [
    [0.00, { turn: 62, lean: -10, ru: v(0.75, 0.35, -0.3), rf: v(0.1, 0.92, -0.3), ra: v(0.15, 0.85, -0.45), rn: v(0.6, 0, -0.6), lu: v(0.1, 0.95, 0.25), lf: v(0.05, 0.97, 0.2), head: -40 }],
    [0.18, { turn: 40, lean: -8, ru: v(0.65, 0.6, -0.2), rf: v(0.05, 0.35, -0.95), ra: v(0.05, -0.9, -0.3), rn: v(0.5, 0, -0.8), lu: v(-0.1, 0.6, 0.6), lf: v(-0.2, 0.2, 0.9), head: -25 }],
    [0.30, { turn: 0, lean: 8, ru: v(0.25, 0.95, 0.2), rf: v(0.12, 0.93, 0.33), ra: v(0.02, 0.88, 0.48), rn: v(0, 0.35, 1), lu: v(-0.3, -0.4, 0.8), lf: v(0, -0.3, 0.95), head: 0 }],
    [0.46, { turn: -32, lean: 26, ru: v(-0.1, 0.1, 0.97), rf: v(-0.3, -0.45, 0.85), ra: v(-0.3, -0.75, 0.55), rn: v(-0.3, 0.3, 1), lu: v(-0.2, -0.8, 0.4), lf: v(0.1, -0.4, 0.9), head: 0 }],
    [0.72, { turn: -40, lean: 14, ru: v(-0.4, -0.7, 0.55), rf: v(-0.65, -0.6, 0.4), ra: v(-0.5, -0.85, -0.1), rn: v(-1, 0, 0.2), lu: v(-0.1, -0.85, 0.3), lf: v(0.2, -0.3, 0.9), head: 0 }],
  ] },
};
/* 회전 걸기(top): 낮게 떨어뜨렸다가 높이 끝냄 · 깎아 치기(slice): 높게 들었다가 낮고 길게 · 로브(lob): 열린 면으로 위로 */
function variant(base, kind) {
  const keys = base.keys.map(([t, p]) => [t, Object.assign({}, p)]);
  const k = (i, o) => Object.assign(keys[i][1], o);
  const side = base === SW.fore ? 1 : -1, s = d => v(d[0] * side, d[1], d[2]);
  if (kind === 'top') { k(1, { ra: s([0.35, -0.75, -0.55]), ru: s([0.7, -0.62, -0.2]) }); k(2, { rn: v(0, -0.12, 1) }); k(3, { ra: s([-0.35, 0.92, -0.1]), rf: s([-0.4, 0.8, 0.4]), ru: s([0.1, 0.65, 0.75]) }); k(4, { ra: s([-0.25, 0.75, -0.6]) }); }
  if (kind === 'slice') { k(0, { ra: s([0.2, 0.95, -0.25]), ru: s([0.55, 0.1, -0.5]), rf: s([0.4, 0.45, -0.6]) }); k(1, { ra: s([0.45, 0.4, -0.8]), rf: s([0.6, 0.1, 0.0]) }); k(2, { rn: v(0, 0.55, 0.85) }); k(3, { ra: s([-0.2, -0.3, 0.93]), ru: s([0.2, -0.3, 0.93]), rf: s([-0.1, -0.35, 0.93]), rn: v(0, 0.8, 0.5) }); k(4, { ra: s([-0.5, -0.4, 0.75]), ru: s([0.0, -0.3, 0.95]), rf: s([-0.4, -0.3, 0.85]) }); }
  if (kind === 'lob') { k(1, { ra: s([0.3, -0.8, -0.5]) }); k(2, { rn: v(0, 0.65, 0.75) }); k(3, { ra: s([-0.1, 0.98, 0.15]), ru: s([0.25, 0.85, 0.45]), rf: s([0.0, 0.95, 0.3]) }); k(4, { ra: s([0.0, 0.95, -0.3]), ru: s([0.2, 0.9, 0.35]), rf: s([0.0, 0.98, -0.1]) }); }
  return { contact: base.contact, keys };
}
for (const side of ['fore', 'back']) for (const kind of ['top', 'slice', 'lob']) SW[side + '_' + kind] = variant(SW[side], kind);
SW.serve = SW.smash;
/* 기뻐하기(주먹 불끈 · 라켓 번쩍) · 아쉬워하기(고개 숙임) — 되풀이 자세 */
const MOOD = {
  cheer: { loop: true, keys: [
    [0.0, { turn: 0, lean: -6, ru: v(0.35, 0.92, 0.1), rf: v(0.1, 0.99, 0.05), ra: v(0.1, 0.95, -0.2), rn: v(0, 0, 1), lu: v(-0.5, -0.1, 0.3), lf: v(-0.1, 0.8, 0.5), head: 0 }],
    [0.22, { turn: 0, lean: -12, ru: v(0.3, 0.95, 0.15), rf: v(0.05, 1, 0.1), ra: v(0.05, 0.98, 0.1), rn: v(0, 0, 1), lu: v(-0.55, -0.3, 0.25), lf: v(-0.25, 0.25, 0.9), head: 0 }],
    [0.44, { turn: 0, lean: -6, ru: v(0.35, 0.92, 0.1), rf: v(0.1, 0.99, 0.05), ra: v(0.1, 0.95, -0.2), rn: v(0, 0, 1), lu: v(-0.5, -0.1, 0.3), lf: v(-0.1, 0.8, 0.5), head: 0 }],
  ] },
  sad: { loop: false, keys: [
    [0.0, { turn: 0, lean: 26, ru: v(0.2, -0.95, 0.15), rf: v(0.1, -0.95, 0.2), ra: v(0.05, -0.6, 0.8), rn: v(-1, 0, 0), lu: v(-0.15, -0.95, 0.1), lf: v(-0.1, -0.95, 0.2), head: 0, nod: 28 }],
  ] },
};

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _m = new THREE.Matrix4();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0), RIGHTAX = new THREE.Vector3(1, 0, 0);
function rotWorld(bone, qw) {
  bone.parent.getWorldQuaternion(_pq);
  _q2.copy(_pq).invert().multiply(qw).multiply(_pq);
  bone.quaternion.premultiply(_q2);
  bone.updateMatrixWorld(true);
}
function aim(bone, child, dir) {
  bone.getWorldPosition(_a); child.getWorldPosition(_b);
  _b.sub(_a).normalize();
  _q.setFromUnitVectors(_b, dir); rotWorld(bone, _q);
}
/* 라켓이 손에 붙은 자세(손 기준) — T 자세에서 «주먹 쥔 손에서 엄지 쪽(앞)으로 뻗고, 면은 손바닥 쪽»으로 잡는다 */
function racketFrame(axis, face, out) {
  _y.copy(axis).normalize(); _z.copy(face); _z.addScaledVector(_y, -_z.dot(_y)).normalize(); _x.crossVectors(_y, _z);
  _m.makeBasis(_x, _y, _z); return out.setFromRotationMatrix(_m);
}

function bakePoses(cast) {
  const root = cloneSkinned(cast.bodies.m);
  const B = {}; root.traverse(o => { if (o.isBone) B[o.name] = o; });
  root.updateMatrixWorld(true);
  // 라켓 ↔ 손: T 자세에서 오른팔은 -X, 손바닥은 아래(-Y), 엄지는 앞(+Z)
  const handBind = B.hand_r.getWorldQuaternion(new THREE.Quaternion());
  const rBind = racketFrame(new THREE.Vector3(-0.38, 0.08, 1), new THREE.Vector3(0, -1, 0), new THREE.Quaternion());
  const racketOff = handBind.clone().invert().multiply(rBind);
  const gripPos = B.hand_r.worldToLocal(B.hand_r.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(-0.085, -0.025, 0.02)));
  // 손가락 쥐기(오른손 꽉 · 왼손 살짝)
  const fingers = {};
  for (const sd of ['r', 'l']) for (const f of ['index', 'middle', 'ring', 'pinky']) for (const j of ['01', '02', '03']) {
    const b = B[`${f}_${j}_${sd}`]; if (!b) continue;
    _q.setFromAxisAngle(new THREE.Vector3(0, 0, sd === 'r' ? 1 : -1), (sd === 'r' ? (j === '01' ? 62 : 80) : (j === '01' ? 30 : 40)) * D2R);
    rotWorld(b, _q); fingers[b.name] = b.quaternion.clone();
  }
  for (const sd of ['r', 'l']) { const b = B['thumb_01_' + sd]; if (!b) continue; _q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), (sd === 'r' ? 25 : 12) * D2R); rotWorld(b, _q); fingers[b.name] = b.quaternion.clone(); }
  // 바탕 자세: 서 있기(1번째 틀)
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(cast.clips.Idle_Loop).play(); mixer.update(0); root.updateMatrixWorld(true);
  const base = {}; for (const n of UPPER) base[n] = B[n].quaternion.clone();
  const reset = () => { for (const n of UPPER) B[n].quaternion.copy(base[n]); root.updateMatrixWorld(true); };
  const rq = new THREE.Quaternion();
  function pose(p) {
    reset();
    const turn = -(p.turn || 0) * D2R, lean = (p.lean || 0) * D2R;
    _q.setFromAxisAngle(UP, turn * 0.3); rotWorld(B.pelvis, _q);
    for (const [n, k] of [['spine_01', 0.25], ['spine_02', 0.25], ['spine_03', 0.2]]) { _q.setFromAxisAngle(UP, turn * k); rotWorld(B[n], _q); }
    // 앞으로 숙임: 가슴이 돈 쪽 기준 오른쪽 축으로
    _a.copy(RIGHTAX).applyAxisAngle(UP, turn); _q.setFromAxisAngle(_a, lean * 0.6); rotWorld(B.spine_02, _q); _q.setFromAxisAngle(_a, lean * 0.4); rotWorld(B.spine_03, _q);
    if (p.ru) { aim(B.upperarm_r, B.lowerarm_r, p.ru); aim(B.lowerarm_r, B.hand_r, p.rf); }
    if (p.ra) {   // 손 = 라켓 자세 × 손잡이 보정의 역
      racketFrame(p.ra, p.rn, rq); _q.copy(rq).multiply(_q2.copy(racketOff).invert());
      B.hand_r.parent.getWorldQuaternion(_pq); B.hand_r.quaternion.copy(_pq.invert().multiply(_q)); B.hand_r.updateMatrixWorld(true);
    }
    if (p.lu) { aim(B.upperarm_l, B.lowerarm_l, p.lu); aim(B.lowerarm_l, B.hand_l, p.lf); }
    _q.setFromAxisAngle(UP, -(p.head || 0) * D2R - turn * 0.55); rotWorld(B.neck_01, _q);
    if (p.nod) { _a.copy(RIGHTAX); _q.setFromAxisAngle(_a, p.nod * D2R); rotWorld(B.Head, _q); }
    const out = {}; for (const n of UPPER) out[n] = B[n].quaternion.clone(); return out;
  }
  // 자세들을 사이사이 채워(Catmull-Rom) 1/30초마다 굽는다
  const mix = (a, b, t) => { const o = {}; for (const k in a) { const x = a[k], y = b[k] == null ? x : b[k]; o[k] = x && x.isVector3 ? x.clone().lerp(y, t).normalize() : lerp(x, y, t); } return o; };
  const cr = (p0, p1, p2, p3, t) => {        // 자세 값마다 Catmull-Rom
    const o = {}, t2 = t * t, t3 = t2 * t, f = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
    for (const k in p1) { const a = p0[k] ?? p1[k], b = p1[k], c = p2[k] ?? b, d = p3[k] ?? c;
      if (b && b.isVector3) o[k] = new THREE.Vector3(f(a.x, b.x, c.x, d.x), f(a.y, b.y, c.y, d.y), f(a.z, b.z, c.z, d.z)).normalize(); else o[k] = f(a, b, c, d); }
    return o;
  };
  function bake(name, def) {
    const ks = def.keys, end = ks[ks.length - 1][0], times = [], vals = {};
    for (const n of UPPER) vals[n] = [];
    const n = Math.max(1, Math.round(end * 30));
    for (let i = 0; i <= n; i++) {
      const t = end * i / n; let j = 0; while (j < ks.length - 2 && t > ks[j + 1][0]) j++;
      const k1 = ks[j], k2 = ks[Math.min(j + 1, ks.length - 1)], u = k2[0] > k1[0] ? (t - k1[0]) / (k2[0] - k1[0]) : 0;
      const p = ks.length < 2 ? k1[1] : cr((ks[j - 1] || k1)[1], k1[1], k2[1], (ks[j + 2] || k2)[1], u);
      const q = pose(p); times.push(t); for (const b of UPPER) vals[b].push(q[b].x, q[b].y, q[b].z, q[b].w);
    }
    const tracks = UPPER.map(b => new THREE.QuaternionKeyframeTrack(b + '.quaternion', times, vals[b]));
    const clip = new THREE.AnimationClip(name, end || 0.001, tracks);
    clip.userData = { contact: def.contact || 0, loop: !!def.loop };
    return clip;
  }
  const out = { racketOff, gripPos, fingers, clips: {} };
  for (const k in SW) out.clips[k] = bake(k, SW[k]);
  for (const k in MOOD) out.clips[k] = bake(k, MOOD[k]);
  out.clips.ready = bake('ready', { keys: [[0, READY]] });
  // 준비 자세에서 라켓 뒤로 빼기(포/백) — 휘두르기 0초 자세
  out.clips.take_fore = bake('take_fore', { keys: [[0, mix(READY, SW.fore.keys[0][1], 1)]] });
  out.clips.take_back = bake('take_back', { keys: [[0, mix(READY, SW.back.keys[0][1], 1)]] });
  out.clips.trophy = bake('trophy', { keys: [[0, SW.smash.keys[0][1]]] });
  mixer.stopAllAction();
  return out;
}

/* ─────────────────────────── 관중 동작(3판) ───────────────────────────
 *  관중 · 심판이 쓰는 온몸 클립을 굽는다: 앉아서 박수(crowd_clap) · 일어나 두 팔 번쩍(crowd_cheer).
 *  바탕 = UAL 앉기(Sitting_Idle_Loop) · 서 있기(Idle_Loop) 한 틀 + 팔 방향만 바꾼다. */
export function aimArms(B, p) {
  if (p.ru) { aim(B.upperarm_r, B.lowerarm_r, p.ru); aim(B.lowerarm_r, B.hand_r, p.rf); }
  if (p.lu) { aim(B.upperarm_l, B.lowerarm_l, p.lu); aim(B.lowerarm_l, B.hand_l, p.lf); }
}
export function crowdClips(cast) {
  if (cast.crowdClips) return cast.crowdClips;
  const root = cloneSkinned(cast.bodies.m), B = {}; root.traverse(o => { if (o.isBone) B[o.name] = o; });
  const bones = Object.values(B), mixer = new THREE.AnimationMixer(root);
  const frame = (clip, t) => { mixer.stopAllAction(); mixer.clipAction(clip).reset().play(); mixer.setTime(t); root.updateMatrixWorld(true); };
  const keys = (clip, t, poses) => poses.map(p => { frame(clip, t); if (p) aimArms(B, p); return { q: bones.map(b => b.quaternion.clone()), p: B.pelvis.position.clone() }; });
  const mk = (name, times, ks) => {
    const tr = bones.map((b, i) => new THREE.QuaternionKeyframeTrack(b.name + '.quaternion', times, ks.flatMap(k => k.q[i].toArray())));
    tr.push(new THREE.VectorKeyframeTrack('pelvis.position', times, ks.flatMap(k => k.p.toArray())));
    return new THREE.AnimationClip(name, times[times.length - 1], tr);
  };
  const S = cast.clips.Sitting_Idle_Loop, I = cast.clips.Idle_Loop;
  const OPEN = { ru: v(0.3, -0.45, 0.84), rf: v(-0.5, 0.5, 0.7), lu: v(-0.3, -0.45, 0.84), lf: v(0.5, 0.5, 0.7) };
  const SHUT = { ru: v(0.2, -0.45, 0.87), rf: v(-0.72, 0.38, 0.58), lu: v(-0.2, -0.45, 0.87), lf: v(0.72, 0.38, 0.58) };
  const UP1 = { ru: v(0.55, 0.82, 0.15), rf: v(0.3, 0.95, 0.08), lu: v(-0.55, 0.82, 0.15), lf: v(-0.3, 0.95, 0.08) };
  const UP2 = { ru: v(0.4, 0.9, 0.18), rf: v(0.12, 0.99, 0.06), lu: v(-0.4, 0.9, 0.18), lf: v(-0.12, 0.99, 0.06) };
  cast.crowdClips = {
    sit: S,
    clap: mk('crowd_clap', [0, 0.13, 0.26], keys(S, 0.2, [OPEN, SHUT, OPEN])),
    cheer: mk('crowd_cheer', [0, 0.32, 0.64], keys(I, 0, [UP1, UP2, UP1])),
  };
  mixer.stopAllAction();
  return cast.crowdClips;
}
export { fitHair, bodyMaterial };

/* ─────────────────────────── 라켓 ─────────────────────────── */
/* 라켓(3판): 테는 납작한 타원 단면(면 안쪽 폭 1.8cm · 두께 2.6cm) · 위쪽 범퍼 · 테 안쪽 구멍 띠 · 열린 목 · 줄(세로 16 · 가로 19)
 * · 팔각 손잡이(감은 그립 줄무늬) · 끝 마개. 길이 약 69cm(어른 라켓). 줄은 가까이서는 한 줄 한 줄, 멀리서는 흰 막처럼 보인다. */
let RACKET_GEO = null;
function flatTube(curve, segs, rIn, rDepth, closed) {      // 면 안쪽 폭 rIn · 두께 rDepth(z) 인 납작한 관
  const g = new THREE.TubeGeometry(curve, segs, rIn, 10, closed), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) * rDepth / rIn);
  g.computeVertexNormals(); return g;
}
function racketGeos() {
  if (RACKET_GEO) return RACKET_GEO;
  const hw = 0.132, hh = 0.168, cy = 0.5;                       // 머리 반너비 · 반높이 · 가운데 높이(손잡이 끝에서)
  const oval = (t, s = 1) => { const a = t * Math.PI * 2; return new THREE.Vector3(Math.sin(a) * hw * s, cy + Math.cos(a) * hh * s, 0); };
  const pts = []; for (let i = 0; i < 72; i++) pts.push(oval(i / 72));
  const frame = flatTube(new THREE.CatmullRomCurve3(pts, true), 120, 0.009, 0.013, true);
  const bp = []; for (let i = -9; i <= 9; i++) bp.push(oval(i / 72, 1.02));           // 위쪽 범퍼(테 바깥 · 검게)
  const bumper = flatTube(new THREE.CatmullRomCurve3(bp), 24, 0.0055, 0.0115, false);
  const gp = []; for (let i = 0; i < 72; i++) gp.push(oval(i / 72, 0.955));            // 테 안쪽 구멍 띠(줄이 걸리는 자리)
  const grommet = flatTube(new THREE.CatmullRomCurve3(gp, true), 120, 0.0028, 0.006, true);
  const thr = s => flatTube(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.205, 0), new THREE.Vector3(s * 0.035, 0.26, 0), new THREE.Vector3(s * 0.085, cy - hh * 0.8, 0), new THREE.Vector3(s * 0.11, cy - hh * 0.58, 0)]), 18, 0.0085, 0.0125, false);
  const shaft = new THREE.CylinderGeometry(0.0115, 0.0145, 0.075, 10); shaft.translate(0, 0.17, 0);          // 손잡이 → 목
  const handle = new THREE.CylinderGeometry(0.0165, 0.0158, 0.2, 8, 1); handle.translate(0, 0.035, 0);       // 팔각 손잡이
  const cap = new THREE.CylinderGeometry(0.0195, 0.018, 0.014, 8); cap.translate(0, -0.071, 0);             // 끝 마개
  const collar = new THREE.CylinderGeometry(0.017, 0.0168, 0.012, 8); collar.translate(0, 0.137, 0);        // 그립 끝 테이프
  // 줄: 세로 16 · 가로 19(테 안쪽 타원에 맞춰 길이를 자름)
  const sg = [], sw = 0.0014, ix = hw * 0.94, iy = hh * 0.94;
  for (let i = 0; i < 16; i++) { const x = -ix + (i + 0.5) / 16 * ix * 2, L = 2 * iy * Math.sqrt(Math.max(0, 1 - (x / ix) ** 2)); const b = new THREE.BoxGeometry(sw, L, sw); b.translate(x, cy, 0.0006); sg.push(b); }
  for (let i = 0; i < 19; i++) { const y = -iy + (i + 0.5) / 19 * iy * 2, L = 2 * ix * Math.sqrt(Math.max(0, 1 - (y / iy) ** 2)); const b = new THREE.BoxGeometry(L, sw, sw); b.translate(0, cy + y, -0.0006); sg.push(b); }
  const strings = mergeGeometries(sg);
  const bed = new THREE.CircleGeometry(1, 48); bed.scale(ix, iy, 1); bed.translate(0, cy, 0);              // 멀리서 보이는 줄 막
  RACKET_GEO = { frame, bumper, grommet, throatL: thr(-1), throatR: thr(1), shaft, handle, cap, collar, strings, bed, head: new THREE.Vector3(0, cy, 0), len: cy + hh };
  return RACKET_GEO;
}
function mergeGeometries(list) {                       // 위치 · 법선만 합치기(줄)
  let n = 0; const parts = list.map(g => { const q = g.index ? g.toNonIndexed() : g; n += q.attributes.position.count; return q; });
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3); let o = 0;
  for (const q of parts) { P.set(q.attributes.position.array, o * 3); N.set(q.attributes.normal.array, o * 3); o += q.attributes.position.count; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); return g;
}
let GRIP_TEX = null;
function gripTex() {                                   // 비스듬히 감은 그립 줄(겹친 자리가 살짝 어둡다)
  if (GRIP_TEX) return GRIP_TEX;
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 256; const g = cv.getContext('2d');
  g.fillStyle = '#f4f4f2'; g.fillRect(0, 0, 64, 256);
  g.strokeStyle = 'rgba(0,0,0,.22)'; g.lineWidth = 3;
  for (let y = -64; y < 320; y += 22) { g.beginPath(); g.moveTo(0, y); g.lineTo(64, y + 26); g.stroke(); }
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`; g.fillRect(Math.random() * 64, Math.random() * 256, 2, 2); }
  GRIP_TEX = new THREE.CanvasTexture(cv); GRIP_TEX.colorSpace = THREE.SRGBColorSpace; GRIP_TEX.wrapS = GRIP_TEX.wrapT = THREE.RepeatWrapping; GRIP_TEX.anisotropy = 4;
  return GRIP_TEX;
}
let BED_TEX = null;
function bedTex() {                                    // 줄 막: 멀리서 줄 무늬가 흰 막으로 모이게(밉맵)
  if (BED_TEX) return BED_TEX;
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d');
  g.fillStyle = 'rgba(240,242,248,.14)'; g.fillRect(0, 0, S, S);
  g.strokeStyle = 'rgba(245,247,255,.95)'; g.lineWidth = 2;
  for (let i = 0; i < 16; i++) { const x = (i + 0.5) / 16 * S; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, S); g.stroke(); }
  for (let i = 0; i < 19; i++) { const y = (i + 0.5) / 19 * S; g.beginPath(); g.moveTo(0, y); g.lineTo(S, y); g.stroke(); }
  BED_TEX = new THREE.CanvasTexture(cv); BED_TEX.anisotropy = 4;
  return BED_TEX;
}
export function makeRacket(color = 0xffe14a) {
  const G = racketGeos(), g = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({ color, roughness: 0.38, metalness: 0.1, clearcoat: 0.6, clearcoatRoughness: 0.25 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b2233, roughness: 0.5, metalness: 0.2 });
  const grip = new THREE.MeshStandardMaterial({ map: gripTex(), roughness: 0.9 });
  const str = new THREE.MeshStandardMaterial({ color: 0xf2f4fa, roughness: 0.45, metalness: 0 });
  for (const [geo, m, sh] of [[G.frame, paint, 1], [G.throatL, paint, 1], [G.throatR, paint, 1], [G.shaft, paint, 1], [G.bumper, dark, 0], [G.grommet, dark, 0], [G.handle, grip, 1], [G.cap, dark, 0], [G.collar, dark, 0], [G.strings, str, 0]]) { const me = new THREE.Mesh(geo, m); me.castShadow = !!sh; g.add(me); }
  const bed = new THREE.Mesh(G.bed, new THREE.MeshStandardMaterial({ map: bedTex(), transparent: true, roughness: 0.6, side: THREE.DoubleSide, depthWrite: false, color: 0xffffff }));
  bed.renderOrder = 3; g.add(bed);
  g.head = new THREE.Object3D(); g.head.position.copy(G.head); g.add(g.head);
  return g;
}

/* ─────────────────────────── 옷 칠하기 셰이더 ─────────────────────────── */
function bodyMaterial(cast, body, skin, kit, bones) {
  const T = cast.tex[body];
  const m = new THREE.MeshStandardMaterial({ map: T[skin] || T.light, normalMap: T.n, normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.58, metalness: 0 });     // 근육 결을 덜 보이게
  const cat = new Float32Array(72); bones.forEach((b, i) => { cat[i] = CLOTH[b.name] || 0; });
  const U = { uCat: { value: cat }, uShirt: { value: new THREE.Color(kit.shirt) }, uShorts: { value: new THREE.Color(kit.shorts) }, uShoes: { value: new THREE.Color(kit.shoes) }, uTrim: { value: new THREE.Color(kit.trim) }, uSleeve: { value: kit.sleeve }, uPants: { value: kit.pants ? 1 : 0 } };
  if (kit.pants) bones.forEach((b, i) => { if (/^calf_/.test(b.name)) cat[i] = 2; });          // 긴바지(관중): 종아리도 바지
  m.userData.U = U;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uCat[72]; uniform float uSleeve; uniform float uPants; varying vec4 vCloth; varying float vBy;')
      // 신발은 발가락이 안 보이게 두툼하게 부풀리고, 셔츠 · 반바지 밑의 몸은 옷 껍데기(body.js) 안쪽으로 살짝 줄인다(옷을 뚫고 나오지 않게)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        { vec4 cw0 = vec4(0.0); for (int i = 0; i < 4; i++) { float c = uCat[int(skinIndex[i])]; float w = skinWeight[i];
            if (c < 0.5) cw0.x += w; else if (c < 1.5) cw0.y += w; else if (c < 2.5) cw0.z += w; else cw0.w += w; }
          if (abs(position.x) > 0.25 + 0.3 * uSleeve) { cw0.x += cw0.y; cw0.y = 0.0; }
          float shoeK = max(smoothstep(0.42, 0.58, cw0.w), step(position.y, 0.115));
          float shortK = smoothstep(0.42, 0.58, cw0.z) * (uPants > 0.5 ? step(0.14, position.y) : smoothstep(0.69, 0.705, position.y));
          float shirtK = smoothstep(0.42, 0.58, cw0.y);
          transformed -= normal * (0.008 * shoeK + 0.02 * max(shirtK, shortK)); }`)      // 신발도 껍데기(body.js 'shoes')가 입혀 준다
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
        { vec4 cw = vec4(0.0); for (int i = 0; i < 4; i++) { float c = uCat[int(skinIndex[i])]; float w = skinWeight[i];
            if (c < 0.5) cw.x += w; else if (c < 1.5) cw.y += w; else if (c < 2.5) cw.z += w; else cw.w += w; }
          // 소매: 팔꿈치 쪽 윗팔은 살로(uSleeve 가 짧을수록)
          float ax = abs(position.x); if (ax > 0.25 + 0.3 * uSleeve) { cw.x += cw.y; cw.y = 0.0; }
          vCloth = cw; vBy = position.y; }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uShirt; uniform vec3 uShorts; uniform vec3 uShoes; uniform vec3 uTrim; varying vec4 vCloth; varying float vBy;\nfloat clothK = 0.0;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        { // 셔츠 · 반바지는 껍데기(body.js)가 입혀 준다 — 몸에는 껍데기 한가운데 밑만 같은 색으로 칠해 둔다(혹시 비칠 때 대비)
          float shirt = smoothstep(0.72, 0.88, vCloth.y), shorts = smoothstep(0.72, 0.88, vCloth.z) * smoothstep(0.75, 0.8, vBy), shoe = max(smoothstep(0.42, 0.58, vCloth.w), step(vBy, 0.115));
          float sock = (1.0 - shoe) * smoothstep(0.215, 0.205, vBy) * step(0.07, vBy);
          float sole = shoe * (1.0 - smoothstep(0.028, 0.034, vBy));
          float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          float fold = 0.82 + 0.35 * clamp(lum * 1.6, 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, uShirt * fold, shirt);
          diffuseColor.rgb = mix(diffuseColor.rgb, uShorts * fold, shorts * (1.0 - shirt));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93) * fold, sock);
          diffuseColor.rgb = mix(diffuseColor.rgb, uShoes * (0.75 + 0.3 * fold), shoe);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95), sole);
          clothK = clamp(shirt + shorts + shoe + sock, 0.0, 1.0); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.88, clothK);')
      .replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale * (1.0 - 0.75 * clothK);');
  };
  m.customProgramCacheKey = () => 'tennis-body';
  return m;
}

/* 머리카락 맞추기: 머리 모형마다 머리 뼈에서 정수리까지가 달라서, 처음 자세에서 머리카락 꼭대기를 정수리 바로 위(gap)로 올린다.
 * (이미 정수리 위에 있는 머리카락은 그대로) */
const HAIR_GAP = { Hair_Buzzed: 0.006, Hair_BuzzedFemale: 0.006 };
const _hb = new THREE.Matrix4(), _hq = new THREE.Quaternion(), _hv3 = new THREE.Vector3(), _hs = new THREE.Vector3();
function fitHair(cast, look, body, hm) {
  let mesh = null; body.traverse(q => { if (!mesh && q.isSkinnedMesh && q.geometry.attributes.position.count > 5000) mesh = q; });
  if (!mesh) return;
  const key = look.body + ':' + look.hair; cast.hairFit = cast.hairFit || {};
  if (cast.hairFit[key] == null) {
    const a = mesh.geometry.attributes.position; let top = -1e9; for (let i = 0; i < a.count; i++) top = Math.max(top, a.getY(i));
    const bi = mesh.skeleton.bones.findIndex(b => b.name === 'Head'); _hb.copy(mesh.skeleton.boneInverses[bi]).invert();
    hm.geometry.computeBoundingBox(); const bb = hm.geometry.boundingBox.clone().applyMatrix4(_hb);
    const dy = top + (HAIR_GAP[look.hair] == null ? 0.022 : HAIR_GAP[look.hair]) - bb.max.y;
    _hb.decompose(_hv3, _hq, _hs);
    cast.hairFit[key] = dy > 0.004 ? new THREE.Vector3(0, dy, 0).applyQuaternion(_hq.invert()) : null;
  }
  if (cast.hairFit[key]) hm.position.copy(cast.hairFit[key]);
}

/* ─────────────────────────── 선수 ─────────────────────────── */
export const LOOKS = [            // 사람마다 다르게: 몸 · 살색 · 머리 모양 · 머리 색
  { body: 'm', skin: 'light', hair: 'Hair_SimpleParted', hairColor: 0x3a2618 },
  { body: 'f', skin: 'light', hair: 'Hair_Buns', hairColor: 0x2a1a12 },
  { body: 'm', skin: 'dark', hair: 'Hair_Buzzed', hairColor: 0x15100c },
  { body: 'f', skin: 'dark', hair: 'Hair_Long', hairColor: 0x6b3a1c },
  { body: 'm', skin: 'light', hair: 'Hair_Long', hairColor: 0xc89a52 },
  { body: 'f', skin: 'light', hair: 'Hair_BuzzedFemale', hairColor: 0xb8562a },
];
export class Player {
  /* o: { look, shirt, shorts, shoes, trim, racket(색), hand 'R'|'L', scale, sleeve(0 짧음 ~ 1 김) } */
  constructor(cast, o = {}) {
    const look = Object.assign({}, LOOKS[0], o.look || {});
    const s = this.s = o.scale || 1;
    this.cast = cast; this.hand = o.hand || 'R';
    const root = this.group = new THREE.Group();
    const body = this.body = cloneSkinned(cast.bodies[look.body]);
    body.scale.set(this.hand === 'L' ? -s : s, s, s);
    root.add(body);
    const B = this.B = {}; body.traverse(q => { if (q.isBone) B[q.name] = q; });
    this.kit = { shirt: o.shirt || 0xff4d5e, shorts: o.shorts == null ? 0xffffff : o.shorts, shoes: o.shoes == null ? 0x384057 : o.shoes, trim: o.trim == null ? 0xffffff : o.trim, sleeve: o.sleeve == null ? 0.3 : o.sleeve };
    body.traverse(q => {
      if (!q.isMesh) return;
      q.castShadow = true; q.receiveShadow = false; q.frustumCulled = false;
      if (/SuperHero|Superhero/i.test(q.name) || (q.isSkinnedMesh && q.geometry.attributes.position.count > 5000)) { q.material = bodyMaterial(cast, look.body, look.skin, this.kit, q.skeleton.bones); this.bodyMat = q.material; }
      else if (/Eye/i.test(q.name) && !/brow/i.test(q.name)) q.material = new THREE.MeshStandardMaterial({ map: cast.tex.eye, roughness: 0.25 });
      else { const [ht, hn] = cast.tex.hair.MI_Hair_1; q.material = new THREE.MeshStandardMaterial({ map: ht, normalMap: hn, color: look.hairColor, roughness: 0.7 }); }
    });
    // 입은 옷: 보통 체형 몸 + 셔츠 · 반바지 껍데기(body.js)
    const bm = bodyMeshOf(body);
    if (bm) {
      this.shirtMat = clothMaterial(this.kit.shirt, this.kit.trim); this.shortsMat = clothMaterial(this.kit.shorts, this.kit.shorts); this.shoesMat = clothMaterial(this.kit.shoes, 0xf4f5f7, { roughness: 0.62 });
      this.clothes = dressBody(cast, look.body, bm, [{ what: 'shirt', sleeve: this.kit.sleeve, material: this.shirtMat, shadow: true }, { what: 'shorts', material: this.shortsMat, shadow: true }, { what: 'shoes', material: this.shoesMat, shadow: true }]);
    }
    // 머리카락
    if (look.hair && cast.hairs[look.hair]) {
      const h = cast.hairs[look.hair], [ht, hn] = cast.tex.hair[h.material.name] || cast.tex.hair.MI_Hair_1;
      const hm = new THREE.Mesh(h.geometry, new THREE.MeshStandardMaterial({ map: ht, normalMap: hn, color: look.hairColor, roughness: 0.62, side: THREE.DoubleSide }));
      hm.castShadow = true; B.Head.add(hm); this.hair = hm;
      fitHair(cast, look, body, hm);
    }
    // 손가락 쥐기
    for (const n in cast.poses.fingers) if (B[n]) B[n].quaternion.copy(cast.poses.fingers[n]);
    // 라켓
    const rk = this.racket = makeRacket(o.racket || 0xffe14a);
    rk.quaternion.copy(cast.poses.racketOff); rk.position.copy(cast.poses.gripPos);
    B.hand_r.add(rk);
    // 발밑 동그란 그림자(진짜 그림자를 못 그리는 가벼운 품질에서도 발이 붙어 보이게)
    // 움직임
    const mx = this.mixer = new THREE.AnimationMixer(body);
    const C = cast.clips;
    this.A = { idle: mx.clipAction(C.Idle_Loop), crouch: mx.clipAction(C.Crouch_Idle_Loop), run: mx.clipAction(C.Jog_Fwd_Loop), sprint: mx.clipAction(C.Sprint_Loop), dance: mx.clipAction(C.Dance_Loop) };
    this.W = {};
    for (const k in this.A) { this.A[k].play(); this.W[k] = k === 'idle' ? 1 : 0; this.A[k].setEffectiveWeight(this.W[k]); }
    this.A.idle.time = Math.random() * 2;
    this.baseName = 'idle';
    // 위쪽 몸 덮어 쓰기: 클립 → 뼈마다 보간기
    this.ov = {}; this._ip = {};
    for (const k in cast.poses.clips) this._ip[k] = cast.poses.clips[k].tracks.map(t => ({ bone: B[t.name.split('.')[0]], ip: t.createInterpolant() }));
    this.layers = [];          // { name, t, w, target, fadeIn, fadeOut, speed, loop, end }
    this.t = Math.random() * 10; this.face = 0; this.act = null; this.ready = 0; this.readySide = 1; this.mood = 0; this.moodT = 0; this.run = 0;
    this._rk = new THREE.Vector3();
  }
  get swinging() { return !!(this.act && this.act.kind !== 'toss'); }
  /* 휘두르기: 공이 맞는 때가 lead 초 뒤가 되게 시작한다(0 이면 지금 맞는 중) */
  swing(kind = 'fore', lead = 0.07, style = '') {
    const name = (kind === 'fore' || kind === 'back') && style ? kind + '_' + style : (kind === 'lob' ? 'fore_lob' : kind);
    const clip = this.cast.poses.clips[name] || this.cast.poses.clips.fore;
    const t0 = clamp(clip.userData.contact - lead, 0, clip.duration);
    this.act = { kind, name, t: t0, dur: clip.duration, contact: clip.userData.contact };
    this._layer('swing', name, t0, 1, 0.05);
  }
  toss(dur = 0.9) { this.act = { kind: 'toss', t: 0, dur }; this._layer('swing', 'trophy', 0, 1, 0.35, true); }
  cheer(dur = 1.6, big = false) { this.mood = 1; this.moodT = dur; this.big = big; }
  sad(dur = 1.4) { this.mood = -1; this.moodT = dur; }
  setReady(amount, side = 1) { this.ready = amount; this.readySide = side; }
  setKit(o) {
    const U = this.bodyMat && this.bodyMat.userData.U; if (!U) return; if (o.shirt != null) U.uShirt.value.set(o.shirt); if (o.shorts != null) U.uShorts.value.set(o.shorts); if (o.trim != null) U.uTrim.value.set(o.trim);
    if (this.shirtMat) { if (o.shirt != null) this.shirtMat.color.set(o.shirt); if (o.trim != null) this.shirtMat.userData.U.uTrim.value.set(o.trim); }
    if (this.shortsMat && o.shorts != null) { this.shortsMat.color.set(o.shorts); this.shortsMat.userData.U.uTrim.value.set(o.shorts); }
  }
  racketWorld(out) { return this.racket.head.getWorldPosition(out); }
  _layer(slot, name, t, w, fadeIn, hold) {
    const L = this.ov[slot] || (this.ov[slot] = { name: '', t: 0, w: 0, target: 0, fade: 0.1, prev: null });
    if (L.name && L.name !== name && L.w > 0.02) L.prev = { name: L.name, t: L.t, w: L.w };      // 앞 동작에서 부드럽게 넘어간다
    L.name = name; L.t = t; L.target = w; L.fade = fadeIn; L.hold = !!hold; L.done = false;
  }
  /* 아래쪽 동작 바꾸기 — 무게를 fade 초 동안 옮겨 섞는다(crossFade). 준비 자세 = 서 있기 반 + 웅크리기 반 */
  _setBase(name, fade, dt) {
    if (name !== this.baseName) { this.baseName = name; if (name === 'dance') this.A.dance.time = 0; }
    const T = {}; for (const k in this.A) T[k] = 0;
    if (name === 'crouch') { T.idle = 0.5; T.crouch = 0.5; } else T[name] = 1;
    const k = 1 - Math.exp(-dt / Math.max(0.01, fade) * 2.3);
    for (const n in this.A) { this.W[n] += (T[n] - this.W[n]) * k; this.A[n].setEffectiveWeight(this.W[n]); }
  }
  /* speed = 달리는 빠르기(m/s), face = 바라보는 방향(라디안, +z 기준 y축 회전), dir = 달리는 방향(라디안 · 없으면 face) */
  update(dt, speed = 0, face = 0, lean = 0, moveDir = null) {
    this.t += dt;
    const run = clamp(speed / 6, 0, 1);
    this.run = lerp(this.run, run, 1 - Math.exp(-dt * 8));
    // 아래쪽: 서 있기 · 준비 · 뛰기 · 춤
    let base = 'idle';
    if (this.moodT > 0 && this.mood > 0 && this.big) base = 'dance';
    else if (speed > 5.6) base = 'sprint';
    else if (speed > 0.9) base = 'run';
    else if (this.ready > 0.05 || this.act) base = 'crouch';
    this._setBase(base, base === 'crouch' ? 0.18 : 0.22, dt);
    this.A.run.setEffectiveTimeScale(clamp(speed / 3.6, 0.6, 1.5));
    this.A.sprint.setEffectiveTimeScale(clamp(speed / 6.4, 0.8, 1.3));
    this.A.crouch.setEffectiveTimeScale(0.6);
    this.mixer.update(dt);
    // 몸 방향: 달릴 때는 달리는 쪽으로 반쯤 돈다(옆으로 뛸 때 몸이 너무 돌지 않게 75°까지)
    let want = face;
    if (moveDir != null && speed > 1.2 && !this.act) { let d = moveDir - face; d = Math.atan2(Math.sin(d), Math.cos(d)); want = face + clamp(d, -1.3, 1.3) * clamp((speed - 1.2) / 2.5, 0, 1); }
    let df = want - this.face; df = Math.atan2(Math.sin(df), Math.cos(df));
    this.face += df * (1 - Math.exp(-dt * 10));
    this.group.rotation.y = this.face;
    // 위쪽: 준비(라켓 뒤로) · 기분 · 휘두르기
    const A = this.act;
    if (A) { A.t += dt; if (A.kind !== 'toss' && A.t >= A.dur) { this.act = null; const L = this.ov.swing; if (L) { L.target = 0; L.fade = 0.25; } } else if (A.kind === 'toss' && A.t >= A.dur + 1.5) { this.act = null; if (this.ov.swing) { this.ov.swing.target = 0; } } }
    let readyName = 'ready', readyW = 0;
    if (!A) {
      if (this.ready > 0.01) { readyName = this.readySide > 0 ? 'take_fore' : 'take_back'; readyW = ease(this.ready); }
      if (this.moodT > 0) { this.moodT -= dt; readyName = this.mood > 0 ? 'cheer' : 'sad'; readyW = this.big ? 0 : 1; }
      else if (readyW < 0.6) { readyW = Math.max(readyW, 0.55 + 0.25 * this.run); if (this.ready <= 0.01) readyName = 'ready'; }
    }
    const R = this.ov.ready || (this.ov.ready = { name: 'ready', t: 0, w: 0, target: 0, fade: 0.2 });
    if (R.name !== readyName) { if (R.w > 0.05) R.prev = { name: R.name, t: R.t, w: R.w }; R.name = readyName; R.t = 0; }
    R.target = A ? 0 : readyW; R.fade = 0.18; R.t += dt;
    for (const k of ['ready', 'swing']) {
      const L = this.ov[k]; if (!L) continue;
      L.w += (L.target - L.w) * (1 - Math.exp(-dt / Math.max(0.01, L.fade) * 2.3));
      if (k === 'swing' && this.act && this.act.kind !== 'toss') L.t = this.act.t; else if (k === 'swing') L.t += 0;
      if (L.prev) { L.prev.w *= Math.exp(-dt * 14); if (L.prev.w < 0.02) L.prev = null; }
    }
    this._apply(this.ov.ready); this._apply(this.ov.swing);
  }
  _apply(L) {
    if (!L) return;
    if (L.prev) this._sample(L.prev.name, L.prev.t, L.prev.w);
    if (L.w > 0.005) this._sample(L.name, L.t, L.w * (L.prev ? 1 : 1));
  }
  _sample(name, t, w) {
    const list = this._ip[name]; if (!list) return;
    const clip = this.cast.poses.clips[name], loop = clip.userData.loop;
    const tt = loop ? t % clip.duration : clamp(t, 0, clip.duration);
    for (const { bone, ip } of list) {
      const r = ip.evaluate(tt);
      _q.set(r[0], r[1], r[2], r[3]);
      bone.quaternion.slerp(_q, clamp(w, 0, 1));
    }
  }
}
