/* tennis/crowd.js — 테니스 관중(3판): 진짜 사람 모형으로 만든 관중 수백 명
 *
 *  ■ 멀리 있는 관중 = «미리 찍은 사람 그림»(임포스터) + 한 번에 그리기(인스턴싱)
 *    불러올 때 Quaternius 사람 모형(옷 입힌 보통 체형 · 4가지 사람 × 4가지 자세 × 7가지 각도)을 그림 묶음(아틀라스) 두 장에 찍는다:
 *      A = 색(살 · 옷 · 머리 — 옷은 흰색으로 찍고 사람마다 색을 입힌다) · B = 겉면 방향(법선) + 부분 번호(살 · 머리 · 셔츠 · 바지 · 모자 · 신발)
 *    화면에서는 사람마다 네모 한 장이 카메라 쪽(세로축)으로 돌고, 보는 각도에 맞는 칸을 골라 그린다.
 *    법선이 있어서 해 · 하늘 빛을 진짜처럼 받는다(해를 보는 쪽 관중석은 밝고, 등진 쪽은 그늘).
 *  ■ 카메라 가까운 몇 명 = 진짜 3D(뼈 · 움직임 · 옷 껍데기) — 0.4초마다 가까운 자리를 골라 바꿔 앉힌다(그 자리 그림은 숨김).
 *  ■ 움직임: 평소엔 앉아서 살짝 흔들림 · 랠리가 길면 술렁(박수 치는 사람이 늘어남) · 득점이면 일어나 두 팔 번쩍(제자리 뛰기).
 *    박수 · 뛰기 박자는 그래픽 칩(셰이더)이 시각으로 계산한다 — 상태가 바뀔 때만 숫자를 올린다.
 *  ■ 품질: q0 가까운 3D 16명 · q1 8명 · q2 이상 0명(그림만).
 */
import { THREE } from '../shared/stage.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { dressBody, bodyMeshOf, CLOTH, clothMaterial } from './body.js';
import { crowdClips, fitHair, bodyMaterial } from './player.js';

const NA = 7, NP = 4, VAR = [                        // 각도 수 · 자세 수 · 사람 종류
  { body: 'm', hair: 'Hair_SimpleParted', legs: 'pants', hat: null },
  { body: 'm', hair: 'Hair_Buzzed', legs: 'shorts', hat: 'cap' },
  { body: 'f', hair: 'Hair_Long', legs: 'pants', hat: null },
  { body: 'f', hair: 'Hair_BuzzedFemale', legs: 'shorts', hat: 'sun' },
];
const POSES = ['sit', 'clapA', 'clapB', 'stand'];
const FW = 1.3, FH = 2.15, CW = 112, CH = 184, COLS = 16;           // 찍는 틀(m) · 칸(px)
const ROWS = Math.ceil(VAR.length * NP * NA / COLS);
const PANTS = Object.assign({}, CLOTH, { calf_l: 2, calf_r: 2 });
/* 색 고르기 */
const SHIRTS = [0xffffff, 0xf4f4f4, 0x1f2f57, 0xd8343f, 0xffd23f, 0x2f8bff, 0x27c46b, 0xff8a3c, 0xf7a1c4, 0x8a5cff, 0x222222, 0x9aa3ad, 0x6fc8ff, 0xe9dcc0, 0x0f6b4a, 0xb02a62];
const LEGS = [0x2b3f66, 0x3a4f7a, 0x1d2333, 0xcdbb96, 0xeeeeee, 0x5a5f68, 0x6b4f3a, 0x223a5e];
const HAIRS = [0x2a1a12, 0x15100c, 0x3a2618, 0x6b3a1c, 0xc89a52, 0x8a8a8a, 0xb8562a, 0x4a3020];
const SKINS = [1.0, 0.97, 0.9, 0.8, 0.66, 0.5];
const HATS = [0xffffff, 0xe8dcc0, 0x1f2f57, 0xd8343f, 0xf3e2a8];
const pick = (a, r) => a[Math.floor(r * a.length) % a.length];
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }

/* 모자: 야구 모자 · 챙 넓은 여름 모자 */
function hatGeo(kind) {
  const parts = [];
  const dome = new THREE.SphereGeometry(0.108, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2); dome.scale(1, 0.82, 1.06); parts.push(dome);
  if (kind === 'cap') { const v = new THREE.CylinderGeometry(0.1, 0.1, 0.008, 16, 1, false, -Math.PI / 2, Math.PI); v.scale(0.95, 1, 0.75); v.translate(0, 0.004, 0.065); parts.push(v); }
  else {           // 챙이 아래로 살짝 처진 여름 모자(접시처럼 떠 보이지 않게)
    const b = new THREE.LatheGeometry([new THREE.Vector2(0.102, 0.004), new THREE.Vector2(0.13, -0.006), new THREE.Vector2(0.158, -0.022), new THREE.Vector2(0.176, -0.04)], 24); parts.push(b);
    const band = new THREE.CylinderGeometry(0.109, 0.11, 0.028, 16, 1, true); band.translate(0, 0.016, 0); parts.push(band);
  }
  return mergePN(parts);
}
function mergePN(list) {
  let n = 0; const ps = list.map(g => { const q = g.index ? g.toNonIndexed() : g; n += q.attributes.position.count; return q; });
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2); let o = 0;
  for (const q of ps) { P.set(q.attributes.position.array, o * 3); N.set(q.attributes.normal.array, o * 3); if (q.attributes.uv) U.set(q.attributes.uv.array, o * 2); o += q.attributes.position.count; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); return g;
}

/* 사람 하나 만들기(찍기 · 가까운 3D 가 같이 씀). mats = { body, eye, brow, shirt, legs, hair, hat } */
function buildPerson(cast, vi, mats) {
  const V = VAR[vi], root = cloneSkinned(cast.bodies[V.body]), B = {};
  root.traverse(o => { if (o.isBone) B[o.name] = o; });
  const bm = bodyMeshOf(root);
  root.traverse(o => { if (!o.isMesh) return; o.frustumCulled = false; if (o === bm) o.material = mats.body; else if (/Eye/i.test(o.name) && !/brow/i.test(o.name)) o.material = mats.eye; else o.material = mats.brow; });
  const clothes = dressBody(cast, V.body, bm, [{ what: 'shirt', sleeve: vi % 2 ? 0.2 : 0.4, material: mats.shirt }, { what: V.legs, material: mats.legs }, { what: 'shoes', material: mats.shoes || mats.legs }]);
  root.updateMatrixWorld(true);
  let hair = null;
  if (V.hair && cast.hairs[V.hair]) { hair = new THREE.Mesh(cast.hairs[V.hair].geometry, mats.hair); hair.frustumCulled = false; B.Head.add(hair); fitHair(cast, { body: V.body, hair: V.hair }, root, hair); }
  let hat = null;
  if (V.hat) {
    const pos = bm.geometry.attributes.position; let top = -1e9; for (let i = 0; i < pos.count; i++) top = Math.max(top, pos.getY(i));
    const hp = new THREE.Vector3(); B.Head.getWorldPosition(hp);
    hat = new THREE.Mesh(hatGeo(V.hat), mats.hat); hat.frustumCulled = false;
    hat.position.copy(B.Head.worldToLocal(new THREE.Vector3(0, top - (V.hat === 'cap' ? 0.06 : 0.068), hp.z + 0.012)));
    hat.quaternion.copy(B.Head.getWorldQuaternion(new THREE.Quaternion()).invert());
    B.Head.add(hat);
  }
  return { root, B, bm, clothes, hair, hat, V };
}

/* ─────────── 찍기용 재질(살 · 옷은 흰색 · 머리는 회색으로 찍고, 부분 번호를 B 에) ─────────── */
const CAP_VS = `
  #include <common>
  #include <skinning_pars_vertex>
  uniform float uCat[72]; uniform float uKind; uniform float uSleeve;
  varying vec2 vUv; varying vec3 vN; varying float vId;
  void main() {
    vUv = uv;
    #include <beginnormal_vertex>
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <begin_vertex>
    float id = uKind;
    #ifdef USE_SKINNING
    if (uKind < -0.5) {          // 몸: 신발 · 살, 옷 밑은 안으로
      vec4 cw = vec4(0.0); for (int i = 0; i < 4; i++) { float c = uCat[int(skinIndex[i])]; float w = skinWeight[i];
        if (c < 0.5) cw.x += w; else if (c < 1.5) cw.y += w; else if (c < 2.5) cw.z += w; else cw.w += w; }
      if (abs(position.x) > 0.25 + 0.3 * uSleeve) { cw.x += cw.y; cw.y = 0.0; }
      id = (cw.w > 0.5 || position.y < 0.115) ? 6.0 : 1.0;
      transformed -= normal * 0.022 * smoothstep(0.4, 0.6, max(cw.y, cw.z * step(0.14, position.y)));
    }
    #endif
    #include <skinning_vertex>
    vId = id;
    vN = normalize(mat3(modelMatrix) * objectNormal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
  }`;
const CAP_FS = `
  uniform sampler2D map; uniform float uHasMap; uniform float uLum; uniform vec3 uColor; uniform float uMode;
  varying vec2 vUv; varying vec3 vN; varying float vId;
  void main() {
    vec3 c = uColor;
    if (uHasMap > 0.5) { vec3 t = texture2D(map, vUv).rgb; c *= uLum > 0.5 ? vec3(min(1.0, dot(t, vec3(0.3, 0.59, 0.11)) * 2.2)) : t; }
    if (vId > 5.5) c = vec3(0.33, 0.34, 0.37);
    vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
    if (uMode < 0.5) gl_FragColor = vec4(pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
    else if (uMode < 1.5) gl_FragColor = vec4(n * 0.5 + 0.5, 1.0);
    else gl_FragColor = vec4(step(2.5, vId) * step(vId, 3.5), step(3.5, vId) * step(vId, 4.5), step(1.5, vId) * step(vId, 2.5), step(4.5, vId) * step(vId, 5.5));
  }`;
function capMat(kind, o = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: CAP_VS, fragmentShader: CAP_FS, side: o.side || THREE.FrontSide, toneMapped: false,
    uniforms: { map: { value: o.map || null }, uHasMap: { value: o.map ? 1 : 0 }, uLum: { value: o.lum ? 1 : 0 }, uColor: { value: new THREE.Color(o.color == null ? 0xffffff : o.color) },
      uMode: { value: 0 }, uKind: { value: kind }, uCat: { value: o.cat || new Float32Array(72) }, uSleeve: { value: o.sleeve || 0 } },
  });
}

/* ─────────── 그림 묶음 찍기 ─────────── */
function bakeAtlas(renderer, cast) {
  const W = COLS * CW, H = ROWS * CH;
  // 밉맵은 다 찍은 뒤 한 번만 만든다(칸마다 만들면 112번 × 3장)
  const mkRT = () => { const rt = new THREE.WebGLRenderTarget(W, H, { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false }); rt.texture.anisotropy = 4; return rt; };
  const rtA = mkRT(), rtB = mkRT(), rtC = mkRT(), RTS = [[rtA, 0], [rtB, 1], [rtC, 2]];
  const scene = new THREE.Scene(), clips = crowdClips(cast);
  const cam = new THREE.OrthographicCamera(-FW / 2, FW / 2, FH / 2, -FH / 2, 0.1, 20);
  const el = 10 * Math.PI / 180;
  const prev = { rt: renderer.getRenderTarget(), auto: renderer.autoClear, cc: renderer.getClearColor(new THREE.Color()), ca: renderer.getClearAlpha(), sh: renderer.shadowMap.enabled };
  renderer.shadowMap.enabled = false; renderer.autoClear = false; renderer.setClearColor(0x000000, 0);
  for (const [rt] of RTS) { rt.scissorTest = false; renderer.setRenderTarget(rt); renderer.clear(true, true, true); }
  for (let vi = 0; vi < VAR.length; vi++) {
    const V = VAR[vi], T = cast.tex[V.body], [ht] = cast.tex.hair.MI_Hair_1;
    const cat = new Float32Array(72);
    const sleeve = vi % 2 ? 0.2 : 0.4;
    const mats = {
      body: capMat(-1, { map: T.light, cat, sleeve }), eye: capMat(0, { map: cast.tex.eye }), brow: capMat(2, { map: ht, lum: 1 }),
      shirt: capMat(3, { color: 0xf2f2f2, side: THREE.DoubleSide }), legs: capMat(4, { color: 0xeeeeee, side: THREE.DoubleSide }),
      hair: capMat(2, { map: (cast.tex.hair[(cast.hairs[V.hair] || {}).material?.name] || cast.tex.hair.MI_Hair_1)[0], lum: 1, side: THREE.DoubleSide }), hat: capMat(5, { color: 0xf4f4f4, side: THREE.DoubleSide }),
      shoes: capMat(6, { side: THREE.DoubleSide }),
    };
    const P = buildPerson(cast, vi, mats);
    P.bm.skeleton.bones.forEach((b, i) => { cat[i] = (V.legs === 'pants' ? PANTS : CLOTH)[b.name] || 0; });
    scene.add(P.root);
    const mixer = new THREE.AnimationMixer(P.root);
    const all = Object.values(mats);
    for (let pi = 0; pi < NP; pi++) {
      const pose = POSES[pi];
      mixer.stopAllAction();
      const [clip, t] = pose === 'sit' ? [clips.sit, 0.2] : pose === 'clapA' ? [clips.clap, 0] : pose === 'clapB' ? [clips.clap, 0.13] : [clips.cheer, 0];
      mixer.clipAction(clip).reset().play(); mixer.setTime(t); P.root.updateMatrixWorld(true);
      for (let ai = 0; ai < NA; ai++) {
        const th = (-90 + ai * 30) * Math.PI / 180, yc = FH / 2;
        cam.position.set(Math.sin(th) * Math.cos(el) * 6, yc + Math.sin(el) * 6, Math.cos(th) * Math.cos(el) * 6); cam.lookAt(0, yc, 0); cam.updateMatrixWorld(true);
        const k = (vi * NP + pi) * NA + ai, x = (k % COLS) * CW, y = Math.floor(k / COLS) * CH;
        for (const [rt, mode] of RTS) {
          for (const m of all) m.uniforms.uMode.value = mode;
          rt.viewport.set(x, y, CW, CH); rt.scissor.set(x, y, CW, CH); rt.scissorTest = true;
          renderer.setRenderTarget(rt); renderer.render(scene, cam);
        }
      }
    }
    mixer.stopAllAction(); scene.remove(P.root);
    for (const m of all) m.dispose();
  }
  const empty = new THREE.Scene();
  for (const [rt] of RTS) { rt.scissorTest = false; rt.viewport.set(0, 0, W, H); rt.scissor.set(0, 0, W, H); rt.texture.generateMipmaps = true; renderer.setRenderTarget(rt); renderer.render(empty, cam); }
  renderer.setRenderTarget(prev.rt); renderer.autoClear = prev.auto; renderer.setClearColor(prev.cc, prev.ca); renderer.shadowMap.enabled = prev.sh;
  return { A: rtA.texture, B: rtB.texture, C: rtC.texture, rts: [rtA, rtB, rtC] };
}

/* ─────────── 화면에 그리는 관중(그림 네모 수백 장) ─────────── */
function impostorMaterial(atlas, U) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0, side: THREE.DoubleSide });
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U, { uAtlasA: { value: atlas.A }, uAtlasB: { value: atlas.B }, uAtlasC: { value: atlas.C } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 iSeat; attribute vec4 iLook; attribute vec3 iShirt; attribute vec3 iLegs; attribute vec4 iMore; attribute vec4 iAnim;
        uniform float uTime; uniform vec2 uCell;
        varying vec2 vAUv; varying vec3 vShirt; varying vec3 vLegs; varying vec3 vHair; varying vec3 vSkin; varying vec3 vHat; varying float vRy;
        vec3 palHair(float i) { return i < 0.5 ? vec3(0.023, 0.010, 0.006) : i < 1.5 ? vec3(0.007, 0.005, 0.004) : i < 2.5 ? vec3(0.04, 0.019, 0.009) : i < 3.5 ? vec3(0.15, 0.04, 0.012) : i < 4.5 ? vec3(0.58, 0.33, 0.08) : i < 5.5 ? vec3(0.25) : i < 6.5 ? vec3(0.48, 0.1, 0.023) : vec3(0.068, 0.03, 0.016); }
        vec3 palHat(float i) { return i < 0.5 ? vec3(0.9) : i < 1.5 ? vec3(0.8, 0.72, 0.53) : i < 2.5 ? vec3(0.014, 0.028, 0.1) : i < 3.5 ? vec3(0.69, 0.04, 0.05) : vec3(0.9, 0.76, 0.4); }`)
      .replace('#include <begin_vertex>', `
        vec3 P = iSeat.xyz; float ry = iSeat.w;
        vec3 toC = cameraPosition - P; vec2 f = normalize(toC.xz + vec2(1e-4, 0.0));
        vec2 F = vec2(sin(ry), cos(ry));
        float th = atan(F.y * f.x - F.x * f.y, dot(F, f));
        float ai = clamp(floor((th + 1.5708) / 0.5236 + 0.5), 0.0, 6.0);
        float mode = iAnim.x, ph = iAnim.y, rate = iAnim.z, pose = 0.0, bob = 0.0, sway = 0.0;
        if (mode > 0.5 && mode < 1.5) pose = 1.0 + step(0.5, fract(uTime * rate + ph));
        else if (mode > 1.5) { pose = 3.0; bob = abs(sin((uTime * rate + ph) * 3.14159)) * 0.09; }
        else sway = sin(uTime * (0.7 + rate * 0.4) + ph * 6.283) * 0.02;
        float k = (iLook.x * 4.0 + pose) * 7.0 + ai;
        vAUv = (vec2(mod(k, 16.0), floor(k / 16.0)) + vec2(uv.x, uv.y)) * uCell;
        float d = length(toC), bias = min(0.45, d * 0.3), sc = (d - bias) / d;
        vec3 R = vec3(f.y, 0.0, -f.x);
        vec3 transformed = P + toC / d * bias + (R * (position.x * ${FW.toFixed(3)} + sway) * iLook.y + vec3(0.0, position.y * ${FH.toFixed(3)} * iLook.y + bob, 0.0)) * sc;
        if (iAnim.w > 0.5) transformed = vec3(0.0, -50.0, 0.0);
        vRy = ry; vShirt = iShirt; vLegs = iLegs; vHair = palHair(iMore.x); vHat = palHat(iMore.z); vSkin = vec3(iLook.z);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uAtlasA; uniform sampler2D uAtlasB; uniform sampler2D uAtlasC;
        varying vec2 vAUv; varying vec3 vShirt; varying vec3 vLegs; varying vec3 vHair; varying vec3 vSkin; varying vec3 vHat; varying float vRy;`)
      .replace('#include <map_fragment>', `
        vec4 tA = texture2D(uAtlasA, vAUv);
        if (tA.a < 0.5) discard;
        vec4 tB = texture2D(uAtlasB, vAUv);
        vec3 alb = pow(clamp(tA.rgb / tA.a, 0.0, 1.0), vec3(2.2));
        vec4 tC = clamp(texture2D(uAtlasC, vAUv) / tA.a, 0.0, 1.0);        // 셔츠 · 바지 · 머리 · 모자 몫(밉맵에서도 섞임이 맞게)
        float rest = clamp(1.0 - tC.r - tC.g - tC.b - tC.a, 0.0, 1.0);
        diffuseColor.rgb = alb * (vSkin * rest + vShirt * tC.r + vLegs * tC.g + vHair * 1.3 * tC.b + vHat * tC.a);
        vec3 nM = normalize(tB.rgb / tA.a * 2.0 - 1.0);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { float cr = cos(vRy), sr = sin(vRy); vec3 nW = vec3(cr * nM.x + sr * nM.z, nM.y, -sr * nM.x + cr * nM.z);
          normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz); }`);
  };
  m.customProgramCacheKey = () => 'tennis-crowd-imp';
  return m;
}

export class TennisCrowd {
  /* seats: [{ x, y, z, ry, s, empty }] — y = 그 줄 바닥 높이 */
  constructor(stage, cast, seats, camera) {
    this.cast = cast; this.camera = camera; this.time = 0; this.every = 1; this.near = 16; this.fx = 1; this.excite = 0; this._lodT = 0; this._f = 0;
    this.group = new THREE.Group();
    const atlas = this.atlas = bakeAtlas(stage.renderer, cast);
    const ppl = this.ppl = seats.filter(s => !s.empty), n = this.n = ppl.length;
    // 사람마다 고정 값
    const R = rng(20251223);
    const iSeat = new Float32Array(n * 4), iLook = new Float32Array(n * 4), iShirt = new Float32Array(n * 3), iLegs = new Float32Array(n * 3), iMore = new Float32Array(n * 4);
    this.iAnim = new Float32Array(n * 4);
    const col = new THREE.Color();
    this.st = ppl.map((s, i) => {
      const vi = Math.floor(R() * VAR.length), skin = pick(SKINS, R()), hairI = Math.floor(R() * 8), hatI = Math.floor(R() * 5);
      const ry = s.ry + (R() - 0.5) * 0.5;
      iSeat.set([s.x, s.y, s.z, ry], i * 4); iLook.set([vi, s.s, skin, 0], i * 4);
      col.set(pick(SHIRTS, R())); iShirt.set([col.r, col.g, col.b], i * 3);
      col.set(pick(LEGS, R())); iLegs.set([col.r, col.g, col.b], i * 3);
      iMore.set([hairI, 0, hatI, 0], i * 4);
      const st = { vi, ry, skin, hairI, hatI, shirt: iShirt.slice(i * 3, i * 3 + 3), legs: iLegs.slice(i * 3, i * 3 + 3), mode: 0, until: 0, delay: 0, want: 0, phase: R(), rate: 0.7 + R() * 0.8, fan: R(), hidden: 0, seat: s };
      this._writeAnim(i, st);
      return st;
    });
    const base = new THREE.PlaneGeometry(1, 1); base.translate(0, 0.5, 0);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index; for (const k of ['position', 'normal', 'uv']) geo.setAttribute(k, base.attributes[k]);
    geo.setAttribute('iSeat', new THREE.InstancedBufferAttribute(iSeat, 4)); geo.setAttribute('iLook', new THREE.InstancedBufferAttribute(iLook, 4));
    geo.setAttribute('iShirt', new THREE.InstancedBufferAttribute(iShirt, 3)); geo.setAttribute('iLegs', new THREE.InstancedBufferAttribute(iLegs, 3));
    geo.setAttribute('iMore', new THREE.InstancedBufferAttribute(iMore, 4));
    this.animAttr = new THREE.InstancedBufferAttribute(this.iAnim, 4); this.animAttr.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('iAnim', this.animAttr);
    geo.instanceCount = n;
    this.U = { uTime: { value: 0 }, uCell: { value: new THREE.Vector2(CW / (COLS * CW), CH / (ROWS * CH)) } };
    const mesh = this.mesh = new THREE.Mesh(geo, impostorMaterial(atlas, this.U));
    mesh.frustumCulled = false; mesh.userData.noAO = true; mesh.renderOrder = 0;
    this.group.add(mesh);
    // 가까운 3D 사람(종류마다 몇 명씩 미리 만들어 둔다)
    this.pool = [];
    this.clips = crowdClips(cast);
    this.setQuality(stage.q || 0);
  }
  _writeAnim(i, st) {
    const a = this.iAnim, rate = st.mode === 1 ? 3.2 + st.rate * 1.4 : st.mode === 2 ? 1.6 + st.rate * 0.6 : st.rate;
    a[i * 4] = st.mode; a[i * 4 + 1] = st.phase; a[i * 4 + 2] = rate; a[i * 4 + 3] = st.hidden;
  }
  _makeNear(vi) {
    const cast = this.cast, V = VAR[vi], T = cast.tex[V.body], [ht, hn] = cast.tex.hair.MI_Hair_1;
    const hairTex = cast.tex.hair[(cast.hairs[V.hair] || {}).material?.name] || cast.tex.hair.MI_Hair_1;
    const mats = { body: null, eye: new THREE.MeshStandardMaterial({ map: cast.tex.eye, roughness: 0.25 }), brow: new THREE.MeshStandardMaterial({ map: ht, normalMap: hn, color: 0x2a1a12, roughness: 0.7 }),
      shirt: clothMaterial(0xffffff, 0xffffff), legs: clothMaterial(0x334466, 0x334466), hair: new THREE.MeshStandardMaterial({ map: hairTex[0], normalMap: hairTex[1], color: 0x2a1a12, roughness: 0.62, side: THREE.DoubleSide }),
      hat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide }), shoes: clothMaterial([0x3a3f4a, 0xf2f2f2, 0x1f2f57, 0x8a8f99][vi], 0xf4f5f7, { roughness: 0.62 }) };
    const P = buildPerson(cast, vi, mats);
    // 몸: 선수와 같은 재질(신발 · 양말 칠하기 · 옷 밑 줄이기)
    P.bm.material = mats.body = bodyMaterial(cast, V.body, 'light', { shirt: 0xffffff, shorts: 0x334466, shoes: 0x3a3f4a, trim: 0xffffff, sleeve: vi % 2 ? 0.2 : 0.4, pants: V.legs === 'pants' }, P.bm.skeleton.bones);
    mats.body.normalScale.set(0.5, 0.5);
    const mixer = new THREE.AnimationMixer(P.root), A = { sit: mixer.clipAction(this.clips.sit), clap: mixer.clipAction(this.clips.clap), cheer: mixer.clipAction(this.clips.cheer) };
    for (const k in A) { A[k].play(); A[k].setEffectiveWeight(k === 'sit' ? 1 : 0); }
    A.sit.time = Math.random() * 1.5;
    const g = new THREE.Group(); g.add(P.root); g.visible = false; this.group.add(g);
    return { vi, g, P, mats, mixer, A, W: { sit: 1, clap: 0, cheer: 0 }, seat: -1, bobPh: Math.random() };
  }
  setQuality(q) {
    this.q = q; this.near = q === 0 ? 16 : q === 1 ? 8 : 0; this.every = q >= 2 ? 3 : 1;
    if (this.near && !this.pool.length) for (let k = 0; k < 20; k++) this.pool.push(this._makeNear(k % VAR.length));
    if (!this.near) this._assign([]);
  }
  /* 가까운 자리 고르기 → 3D 사람 앉히기 */
  lod(camera, force) {
    if (!this.near || !camera) return;
    this._lodT -= 1; if (this._lodT > 0 && !force) return; this._lodT = 24;
    camera.updateMatrixWorld(); const fr = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const cp = camera.position, sph = new THREE.Sphere(new THREE.Vector3(), 1.1), cand = [];
    for (let i = 0; i < this.n; i++) { const s = this.st[i].seat; const d2 = (s.x - cp.x) ** 2 + (s.y + 0.9 - cp.y) ** 2 + (s.z - cp.z) ** 2; if (d2 > 17 * 17) continue; sph.center.set(s.x, s.y + 0.9, s.z); if (fr.intersectsSphere(sph)) cand.push([d2, i]); }
    cand.sort((a, b) => a[0] - b[0]);
    this._assign(cand.slice(0, this.near * 2).map(c => c[1]));
  }
  _assign(want) {
    const keep = new Set(), free = [];
    const wantSet = new Set(want);
    for (const m of this.pool) { if (m.seat >= 0 && wantSet.has(m.seat)) keep.add(m.seat); else free.push(m); }
    const used = []; let count = keep.size;
    for (const i of want) {
      if (count >= this.near) break; if (keep.has(i)) continue;
      const k = free.findIndex(m => m.vi === this.st[i].vi); if (k < 0) continue;
      const m = free.splice(k, 1)[0]; used.push([m, i]); count++;
    }
    for (const m of free) if (m.seat >= 0) { this.st[m.seat].hidden = 0; this._writeAnim(m.seat, this.st[m.seat]); m.seat = -1; m.g.visible = false; }
    for (const [m, i] of used) {
      if (m.seat >= 0) { this.st[m.seat].hidden = 0; this._writeAnim(m.seat, this.st[m.seat]); }
      const st = this.st[i], s = st.seat; m.seat = i; m.g.visible = true;
      m.g.position.set(s.x, s.y, s.z); m.g.rotation.y = st.ry; m.g.scale.setScalar(s.s);
      m.mats.shirt.color.setRGB(st.shirt[0], st.shirt[1], st.shirt[2]); m.mats.shirt.userData.U.uTrim.value.copy(m.mats.shirt.color);
      m.mats.legs.color.setRGB(st.legs[0], st.legs[1], st.legs[2]); m.mats.legs.userData.U.uTrim.value.copy(m.mats.legs.color);
      const hc = [0x2a1a12, 0x15100c, 0x3a2618, 0x6b3a1c, 0xc89a52, 0x8a8a8a, 0xb8562a, 0x4a3020][st.hairI]; m.mats.hair.color.set(hc); m.mats.brow.color.set(hc);
      m.mats.body.color.setScalar(st.skin); m.mats.hat.color.set(HATS[st.hatI]);
      // 앉히자마자 그 자리 동작으로(섞기 없이) — 첫 장면에서 뼈가 처음 자세(T)로 보이지 않게
      const want = st.mode === 2 ? 'cheer' : st.mode === 1 ? 'clap' : 'sit';
      for (const n in m.A) { m.W[n] = n === want ? 1 : 0; m.A[n].setEffectiveWeight(m.W[n]); }
      m.mixer.update(0);
      const U = m.mats.body.userData.U; if (U) { U.uShirt.value.copy(m.mats.shirt.color); U.uShorts.value.copy(m.mats.legs.color); }
      st.hidden = 1; this._writeAnim(i, st);
    }
    this.animAttr.needsUpdate = true;
  }
  /* 랠리 길이에 따른 술렁임(0~1) */
  setExcite(e) { this.excite = Math.max(0, Math.min(1, e)); }
  /* 박수 · 환호: a 0~1(1 = 득점 · 경기 끝) */
  cheer(a = 1) {
    const now = this.time;
    for (const st of this.st) {
      const r = st.fan;
      if (a >= 0.6 && r < a * 0.85) { st.want = 2; st.delay = now + (1 - r) * 0.45 + Math.random() * 0.15; st.until = st.delay + 1.6 + a * 1.4 + Math.random(); }
      else if (r < a + 0.25) { if (st.want < 2 || st.until < now) { st.want = 1; st.delay = now + Math.random() * 0.3; st.until = st.delay + 1.2 + a * 2 + Math.random(); } }
    }
  }
  update(dt, fx = 1) {
    this.time += dt; this.U.uTime.value = this.time; this.fx = fx;
    if (++this._f % this.every === 0) {
      let ch = false; const now = this.time, ex = this.excite;
      for (let i = 0; i < this.n; i++) {
        const st = this.st[i];
        let m = 0;
        if (st.want && now >= st.delay && now < st.until) m = st.want;
        else if (st.want && now >= st.until) st.want = 0;
        if (!m && ex > 0.05 && st.fan < ex * 0.45) m = 1;            // 긴 랠리: 박수 치는 사람이 늘어난다
        if (m !== st.mode) { st.mode = m; this._writeAnim(i, st); ch = true; }
      }
      if (ch) this.animAttr.needsUpdate = true;
    }
    // 가까운 3D 사람
    if (this.near) {
      this.lod(this.camera);
      for (const m of this.pool) {
        if (m.seat < 0) continue;
        const st = this.st[m.seat], want = st.mode === 2 ? 'cheer' : st.mode === 1 ? 'clap' : 'sit';
        const k = 1 - Math.exp(-dt * 9);
        for (const n in m.A) { m.W[n] += ((n === want ? 1 : 0) - m.W[n]) * k; m.A[n].setEffectiveWeight(m.W[n]); }
        m.A.clap.setEffectiveTimeScale(st.mode === 1 ? (3.2 + st.rate * 1.4) * 0.26 : 1);
        m.mixer.update(dt);
        const s = st.seat;
        m.g.position.y = s.y + (st.mode === 2 ? Math.abs(Math.sin((this.time * (1.6 + st.rate * 0.6) + st.phase) * Math.PI)) * 0.09 * m.W.cheer : 0);
      }
    }
  }
  /* 화면에 보이는 사람 수(시험용) */
  get counts() { return { people: this.n, near: this.pool.filter(m => m.seat >= 0).length, standing: this.st.filter(s => s.mode === 2).length, clapping: this.st.filter(s => s.mode === 1).length }; }
}

/* 심판: 의자에 앉은 3D 사람 한 명 — 공 쪽으로 고개를 돌린다 */
export class Umpire {
  constructor(cast, pos, ry) {
    const [ht, hn] = cast.tex.hair.MI_Hair_1;
    const mats = { body: null, eye: new THREE.MeshStandardMaterial({ map: cast.tex.eye, roughness: 0.25 }),
      brow: new THREE.MeshStandardMaterial({ map: ht, normalMap: hn, color: 0x2a1a12, roughness: 0.7 }), shirt: clothMaterial(0x1f2f57, 0xffffff), legs: clothMaterial(0xd9d2c0, 0xd9d2c0),
      hair: new THREE.MeshStandardMaterial({ map: ht, normalMap: hn, color: 0x2a1a12, roughness: 0.62, side: THREE.DoubleSide }), hat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide }),
      shoes: clothMaterial(0x22252c, 0xf4f5f7, { roughness: 0.62 }) };
    const P = this.P = buildPerson(cast, 0, mats);
    P.bm.material = bodyMaterial(cast, 'm', 'light', { shirt: 0x1f2f57, shorts: 0xd9d2c0, shoes: 0x22252c, trim: 0xffffff, sleeve: 0.4, pants: true }, P.bm.skeleton.bones);
    for (const c of P.clothes) c.castShadow = true;
    P.bm.castShadow = true;
    this.group = new THREE.Group(); this.group.add(P.root); this.group.position.copy(pos); this.group.rotation.y = ry;
    this.mixer = new THREE.AnimationMixer(P.root); this.mixer.clipAction(crowdClips(cast).sit).play();
    this.look = 0; this._q = new THREE.Quaternion(); this._q2 = new THREE.Quaternion(); this._pq = new THREE.Quaternion(); this._ax = new THREE.Vector3(0, 1, 0);
  }
  /* target: 볼 세계 자리 */
  update(dt, target) {
    this.mixer.update(dt);
    if (target) {
      const g = this.group, dx = target.x - g.position.x, dz = target.z - g.position.z;
      let a = Math.atan2(dx, dz) - g.rotation.y; a = Math.atan2(Math.sin(a), Math.cos(a));
      a = Math.max(-1.2, Math.min(1.2, a));
      this.look += (a - this.look) * (1 - Math.exp(-dt * 6));
      // 목 · 머리를 세계 위쪽 축으로 돌린다(뼈마다 제 축이 달라서 부모 기준으로 바꿔 곱한다)
      this.P.root.updateMatrixWorld(true);
      for (const [b, k] of [[this.P.B.neck_01, 0.45], [this.P.B.Head, 0.4]]) {
        if (!b) continue;
        b.parent.getWorldQuaternion(this._pq); this._q.setFromAxisAngle(this._ax, this.look * k);
        this._q2.copy(this._pq).invert().multiply(this._q).multiply(this._pq); b.quaternion.premultiply(this._q2); b.updateMatrixWorld(true);
      }
    }
  }
}
export const CROWD_INFO = { variants: VAR.length, poses: NP, angles: NA, cell: [CW, CH], atlas: [COLS * CW, ROWS * CH] };
