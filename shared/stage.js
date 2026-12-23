/* shared/stage.js — 게임들이 같이 쓰는 3D 무대 도구(three.js 0.160.0)
 *   Stage       : 그리는 틀 + 빛 번짐(bloom) + 품질 단계(0 좋음 ~ 3 가벼움)
 *   FloorMirror : 반짝이는 바닥에 비치는 그림(평면 반사)
 *   makeEnv     : 공 · 핀이 반짝이게 하는 둘레 빛 그림
 *   Trail       : 공 꼬리 · 휘두른 자국(리본)
 *   Sparks      : 부딪힐 때 튀는 불꽃 알갱이
 *   Crowd       : 관중(한 번에 그리는 사람 여럿)
 *   그 밖        : canvasTex · glow · mergeGeos
 */
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.min.js';
export { THREE };

const APPLE_TOUCH = (() => { try { const ua = navigator.userAgent || ''; return /iP(hone|ad|od)/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); } catch (e) { return false; } })();

/* 품질 단계: dpr = 화면 배율 상한, bloom = 빛 번짐, mirror = 바닥 반사 그림 크기(화면의 몇 배 · 0 이면 끔), fx = 알갱이 · 관중 움직임 양 */
export const QUALITY = [
  { dpr: 2.0, bloom: true, mirror: 0.5, fx: 1.0 },
  { dpr: 1.5, bloom: true, mirror: 0.4, fx: 0.7 },
  { dpr: 1.25, bloom: false, mirror: 0, fx: 0.45 },
  { dpr: 1.0, bloom: false, mirror: 0, fx: 0.25 },
];

const TRI = new THREE.BufferGeometry();
TRI.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
TRI.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

let HDR_OK = true;
export class Stage {
  constructor(canvas, o = {}) {
    this.canvas = canvas;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
    // 16비트(밝기 넓은) 그림에 그릴 수 있는 기기인가. 안 되면 빛 번짐 · 16비트 반사 없이 바로 그린다(주소에 ?nohdr 를 붙이면 일부러 그렇게 해 본다)
    this.hdr = HDR_OK = !!(r.capabilities.isWebGL2 && (r.extensions.has('EXT_color_buffer_float') || r.extensions.has('EXT_color_buffer_half_float'))) && !/[?&]nohdr\b/.test(location.search);
    // 그래픽이 끊기면(오래 가려 뒀다 돌아올 때) 멈춘 화면으로 두지 않고, 돌아오는 대로 쪽을 다시 연다(방 번호는 그대로라 폰은 저절로 다시 붙는다)
    canvas.addEventListener('webglcontextlost', e => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => location.reload());
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = o.exposure == null ? 1.0 : o.exposure;
    this.bloom = { strength: o.bloom == null ? 0.7 : o.bloom, threshold: o.threshold == null ? 1.0 : o.threshold, knee: 0.6, levels: 4 };
    this.look = { saturation: o.saturation == null ? 1.08 : o.saturation, vignette: o.vignette == null ? 0.3 : o.vignette };
    this.q = -1; this.Q = QUALITY[0]; this.w = 0; this.h = 0; this.rtScene = null; this.rtLv = []; this.external = !!o.external;
    this._qs = new THREE.Scene(); this._qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this._quad = new THREE.Mesh(TRI, null); this._quad.frustumCulled = false; this._qs.add(this._quad);
    const sm = (fs, uniforms, add) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NoBlending, transparent: !!add });
    this.mPre = sm(`varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 texel; uniform float threshold; uniform float knee;
      void main(){ vec3 c = (texture2D(tSrc, vUv + texel * vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + texel * vec2(1.0, -1.0)).rgb + texture2D(tSrc, vUv + texel * vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + texel * vec2(1.0, 1.0)).rgb) * 0.25;
        c = min(c, vec3(24.0)); float br = max(c.r, max(c.g, c.b)); float soft = clamp(br - threshold + knee, 0.0, 2.0 * knee); soft = soft * soft / (4.0 * knee + 0.0001);
        gl_FragColor = vec4(c * max(soft, br - threshold) / max(br, 0.0001), 1.0); }`, { tSrc: { value: null }, texel: { value: new THREE.Vector2() }, threshold: { value: 1 }, knee: { value: 0.5 } });
    this.mDown = sm(`varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 texel;
      void main(){ vec3 s = texture2D(tSrc, vUv).rgb * 4.0; s += texture2D(tSrc, vUv + texel * vec2(-1.0, -1.0)).rgb; s += texture2D(tSrc, vUv + texel * vec2(1.0, -1.0)).rgb; s += texture2D(tSrc, vUv + texel * vec2(-1.0, 1.0)).rgb; s += texture2D(tSrc, vUv + texel * vec2(1.0, 1.0)).rgb; gl_FragColor = vec4(s / 8.0, 1.0); }`, { tSrc: { value: null }, texel: { value: new THREE.Vector2() } });
    this.mUp = sm(`varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 texel;
      void main(){ vec3 s = texture2D(tSrc, vUv + texel * vec2(-2.0, 0.0)).rgb + texture2D(tSrc, vUv + texel * vec2(2.0, 0.0)).rgb + texture2D(tSrc, vUv + texel * vec2(0.0, -2.0)).rgb + texture2D(tSrc, vUv + texel * vec2(0.0, 2.0)).rgb;
        s += (texture2D(tSrc, vUv + texel * vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + texel * vec2(1.0, 1.0)).rgb + texture2D(tSrc, vUv + texel * vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + texel * vec2(1.0, -1.0)).rgb) * 2.0; gl_FragColor = vec4(s / 12.0, 1.0); }`, { tSrc: { value: null }, texel: { value: new THREE.Vector2() } }, true);
    this.mFinal = sm(`varying vec2 vUv; uniform sampler2D tScene; uniform sampler2D tBloom; uniform float strength; uniform float saturation; uniform float vignette; uniform float flash;
      void main(){ vec3 c = texture2D(tScene, vUv).rgb + texture2D(tBloom, vUv).rgb * strength; float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = mix(vec3(l), c, saturation);
        vec2 d = vUv - 0.5; c *= 1.0 - vignette * dot(d, d) * 1.6; c += flash; gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`, { tScene: { value: null }, tBloom: { value: null }, strength: { value: 0.7 }, saturation: { value: 1.08 }, vignette: { value: 0.3 }, flash: { value: 0 } });
    this.flash = 0;                                     // 번쩍(0~1) — 게임이 올리면 저절로 사그라든다
    this.setQuality(o.quality || 0);
  }
  /* 품질 단계 바꾸기(0~3) */
  setQuality(q) {
    q = Math.max(0, Math.min(QUALITY.length - 1, q | 0));
    if (q === this.q) return;
    this.q = q; this.Q = QUALITY[q];
    this.resize(true);
  }
  resize(force) {
    const cv = this.canvas, w = cv.clientWidth || window.innerWidth, h = cv.clientHeight || window.innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, this.Q.dpr);
    if (!force && w === this.w && h === this.h && pr === this.pr) return false;
    this.w = w; this.h = h; this.pr = pr;
    this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h, false);
    this.pw = Math.max(2, Math.floor(w * pr)); this.ph = Math.max(2, Math.floor(h * pr));
    this._free();
    if (this.Q.bloom && this.hdr && !this.external) {      // external = 게임이 화면 다듬기를 따로 한다(테니스 post.js) — 여기 그림판은 만들지 않는다
      try {
        const samples = APPLE_TOUCH || pr >= 2 ? 0 : 4;      // 아이패드는 화면이 촘촘해서 겹쳐 그리기(MSAA) 없이도 매끈하다
        this.rtScene = new THREE.WebGLRenderTarget(this.pw, this.ph, { type: THREE.HalfFloatType, samples, depthBuffer: true, stencilBuffer: false });
        let lw = this.pw, lh = this.ph;
        for (let i = 0; i < this.bloom.levels; i++) { lw = Math.max(2, lw >> 1); lh = Math.max(2, lh >> 1); this.rtLv.push(new THREE.WebGLRenderTarget(lw, lh, { type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false })); }
      } catch (e) { this._free(); }
    }
    return true;
  }
  _free() { if (this.rtScene) this.rtScene.dispose(); this.rtScene = null; for (const t of this.rtLv) t.dispose(); this.rtLv = []; }
  _pass(mat, src, dst) {
    mat.uniforms.tSrc.value = src.texture; mat.uniforms.texel.value.set(1 / src.width, 1 / src.height);
    this._quad.material = mat; this.renderer.setRenderTarget(dst); this.renderer.render(this._qs, this._qc);
  }
  render(scene, camera, dt = 0.016) {
    const r = this.renderer;
    this.flash = Math.max(0, this.flash - dt * 2.5);
    if (!this.rtScene) { r.setRenderTarget(null); r.render(scene, camera); return; }
    r.setRenderTarget(this.rtScene); r.render(scene, camera);
    const L = this.rtLv, auto = r.autoClear;
    this.mPre.uniforms.threshold.value = this.bloom.threshold; this.mPre.uniforms.knee.value = this.bloom.knee;
    this._pass(this.mPre, this.rtScene, L[0]);
    for (let i = 1; i < L.length; i++) this._pass(this.mDown, L[i - 1], L[i]);
    r.autoClear = false;
    for (let i = L.length - 2; i >= 0; i--) this._pass(this.mUp, L[i + 1], L[i]);
    r.autoClear = auto;
    const u = this.mFinal.uniforms;
    u.tScene.value = this.rtScene.texture; u.tBloom.value = L[0].texture; u.strength.value = this.bloom.strength; u.saturation.value = this.look.saturation; u.vignette.value = this.look.vignette; u.flash.value = this.flash * 0.6;
    this._quad.material = this.mFinal; r.setRenderTarget(null); r.render(this._qs, this._qc);
  }
}

/* ═══════════════════════════════ 바닥 반사 ═══════════════════════════════
 *  y = 높이 인 수평 바닥에 비친 그림을 한 번 더 그려 둔다. 바닥 셰이더는 tex · matrix 로 그 그림을 읽는다.            */
const _n = new THREE.Vector3(), _rp = new THREE.Vector3(), _cp = new THREE.Vector3(), _view = new THREE.Vector3(), _look = new THREE.Vector3(), _target = new THREE.Vector3();
const _rot = new THREE.Matrix4(), _plane = new THREE.Plane(), _clip = new THREE.Vector4(), _q4 = new THREE.Vector4();
export class FloorMirror {
  constructor(o = {}) {
    this.y = o.y || 0; this.cam = new THREE.PerspectiveCamera();
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: HDR_OK ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: true, stencilBuffer: false });
    this.matrix = new THREE.Matrix4(); this.hide = []; this.enabled = true; this.blank = null;
  }
  get texture() { return this.rt.texture; }
  setSize(w, h) { w = Math.max(2, w | 0); h = Math.max(2, h | 0); if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h); }
  render(renderer, scene, camera) {
    if (!this.enabled) return false;
    _n.set(0, 1, 0); _rp.set(0, this.y, 0); _cp.setFromMatrixPosition(camera.matrixWorld);
    _view.subVectors(_rp, _cp);
    if (_view.dot(_n) > 0) return false;
    _view.reflect(_n).negate().add(_rp);
    _rot.extractRotation(camera.matrixWorld);
    _look.set(0, 0, -1).applyMatrix4(_rot).add(_cp);
    _target.subVectors(_rp, _look).reflect(_n).negate().add(_rp);
    const vc = this.cam;
    vc.position.copy(_view); vc.up.set(0, 1, 0).applyMatrix4(_rot).reflect(_n); vc.lookAt(_target);
    vc.near = camera.near; vc.far = camera.far; vc.updateMatrixWorld(); vc.projectionMatrix.copy(camera.projectionMatrix);
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse);
    // 바닥 아래는 그리지 않게: 가까운 절단면을 바닥 평면에 맞춘다
    _plane.setFromNormalAndCoplanarPoint(_n, _rp).applyMatrix4(vc.matrixWorldInverse);
    _clip.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
    const pm = vc.projectionMatrix.elements;
    _q4.x = (Math.sign(_clip.x) + pm[8]) / pm[0]; _q4.y = (Math.sign(_clip.y) + pm[9]) / pm[5]; _q4.z = -1.0; _q4.w = (1.0 + pm[10]) / pm[14];
    _clip.multiplyScalar(2.0 / _clip.dot(_q4));
    pm[2] = _clip.x; pm[6] = _clip.y; pm[10] = _clip.z + 1.0 - 0.003; pm[14] = _clip.w;
    const vis = this.hide.map(o => o.visible); for (const o of this.hide) o.visible = false;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.rt); renderer.render(scene, vc); renderer.setRenderTarget(prev);
    this.hide.forEach((o, i) => { o.visible = vis[i]; });
    return true;
  }
}

/* ═══════════════════════════════ 둘레 빛 그림(환경 맵) ═══════════════════════════════ */
export function makeEnv(renderer, panels, base = 0x26324a) {
  const pm = new THREE.PMREMGenerator(renderer), sc = new THREE.Scene();
  sc.add(new THREE.Mesh(new THREE.BoxGeometry(12, 12, 12), new THREE.MeshBasicMaterial({ color: base, side: THREE.BackSide })));
  for (const p of panels) {                           // { color, pos:[x,y,z], size:[w,h], power }
    const m = new THREE.Mesh(new THREE.PlaneGeometry(p.size[0], p.size[1]), new THREE.MeshBasicMaterial({ color: new THREE.Color(p.color).multiplyScalar(p.power || 1), side: THREE.DoubleSide }));
    m.position.set(p.pos[0], p.pos[1], p.pos[2]); m.lookAt(0, 0, 0); sc.add(m);
  }
  const tex = pm.fromScene(sc, 0.035).texture; pm.dispose();
  sc.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  return tex;
}

/* ═══════════════════════════════ 작은 도구 ═══════════════════════════════ */
export function canvasTex(w, h, draw, o = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = o.linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  if (o.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = o.aniso || 4; if (o.nearest) { t.magFilter = THREE.NearestFilter; }
  return t;
}
let _glowTex = null;
export function glowTex() {
  if (!_glowTex) _glowTex = canvasTex(128, 128, (g, w) => { const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,.55)'); r.addColorStop(0.6, 'rgba(255,255,255,.12)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, w, w); });
  return _glowTex;
}
/* 빛 번지는 동그라미(늘 카메라를 봄) */
export function glow(color, size = 1, opacity = 1) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
  s.scale.set(size, size, 1); return s;
}
/* 여러 도형을 하나로 합치기(한 번에 그리게). list = [BufferGeometry | { g, color }] — color 를 주면 꼭짓점 색으로 굽는다 */
export function mergeGeos(list) {
  let n = 0, hasColor = false;
  const parts = list.map(it => { const g0 = it.g || it, g = g0.index ? g0.toNonIndexed() : g0; n += g.attributes.position.count; if (it.color != null) hasColor = true; return { g, color: it.color }; });
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = hasColor ? new Float32Array(n * 3) : null, c = new THREE.Color();
  let o = 0;
  for (const p of parts) {
    const k = p.g.attributes.position.count;
    pos.set(p.g.attributes.position.array, o * 3);
    if (p.g.attributes.normal) nor.set(p.g.attributes.normal.array, o * 3);
    if (col) { c.set(p.color == null ? 0xffffff : p.color); for (let i = 0; i < k; i++) { col[(o + i) * 3] = c.r; col[(o + i) * 3 + 1] = c.g; col[(o + i) * 3 + 2] = c.b; } }
    o += k;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}
/* 도형을 옮기고 돌려서 돌려준다(합치기 전에 씀) */
export function placed(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
  return g.clone().applyMatrix4(m);
}

/* ═══════════════════════════════ 꼬리(리본) ═══════════════════════════════ */
const _t1 = new THREE.Vector3(), _t2 = new THREE.Vector3(), _t3 = new THREE.Vector3();
export class Trail {
  constructor(o = {}) {
    const n = this.n = o.n || 28; this.width = o.width || 0.1; this.pts = []; this.gain = o.gain == null ? 1 : o.gain;
    this.color = new THREE.Color(o.color == null ? 0xffffff : o.color);
    this.pos = new Float32Array(n * 6); this.col = new Float32Array(n * 8);
    const g = this.geo = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    const idx = []; for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx); g.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: o.additive === false ? THREE.NormalBlending : THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
  }
  reset() { this.pts.length = 0; this.geo.setDrawRange(0, 0); }
  push(v) { let p; if (this.pts.length >= this.n) p = this.pts.pop(); else p = new THREE.Vector3(); p.copy(v); this.pts.unshift(p); }
  update(camera, alpha = 1) {
    const P = this.pts, m = P.length;
    if (m < 2 || alpha <= 0.001) { this.geo.setDrawRange(0, 0); return; }
    const c = this.color;
    for (let i = 0; i < m; i++) {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(m - 1, i + 1)];
      _t1.subVectors(a, b); _t2.subVectors(camera.position, P[i]); _t3.crossVectors(_t1, _t2);
      const len = _t3.length(), k = 1 - i / (m - 1), w = this.width * (0.25 + 0.75 * k) / (len || 1), al = k * k * alpha * this.gain;
      const o = i * 6, q = i * 8;
      this.pos[o] = P[i].x + _t3.x * w; this.pos[o + 1] = P[i].y + _t3.y * w; this.pos[o + 2] = P[i].z + _t3.z * w;
      this.pos[o + 3] = P[i].x - _t3.x * w; this.pos[o + 4] = P[i].y - _t3.y * w; this.pos[o + 5] = P[i].z - _t3.z * w;
      this.col[q] = this.col[q + 4] = c.r; this.col[q + 1] = this.col[q + 5] = c.g; this.col[q + 2] = this.col[q + 6] = c.b; this.col[q + 3] = this.col[q + 7] = al;
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.color.needsUpdate = true;
    this.geo.setDrawRange(0, (m - 1) * 6);
  }
}

/* ═══════════════════════════════ 불꽃 알갱이 ═══════════════════════════════ */
export class Sparks {
  constructor(n = 240, o = {}) {
    this.n = n; this.i = 0; this.live = 0;
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 3); this.vel = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n); this.base = new Float32Array(n * 3); this.grav = new Float32Array(n);
    const g = this.geo = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.points = new THREE.Points(g, new THREE.PointsMaterial({ size: o.size || 0.12, map: glowTex(), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true }));
    this.points.frustumCulled = false; this.points.renderOrder = 6;
    for (let i = 0; i < n; i++) this.pos[i * 3 + 1] = -999;
  }
  /* o = { speed, up(위쪽 치우침), color, life, gravity, spread(처음 퍼진 자리) } */
  emit(p, count, o = {}) {
    const c = new THREE.Color(o.color == null ? 0xffffff : o.color), sp = o.speed || 3, up = o.up == null ? 0.5 : o.up;
    for (let k = 0; k < count; k++) {
      const i = this.i; this.i = (this.i + 1) % this.n;
      const a = Math.random() * 6.283, z = Math.random() * 2 - 1, r = Math.sqrt(1 - z * z), s = sp * (0.35 + Math.random() * 0.65), sd = o.spread || 0;
      this.pos[i * 3] = p.x + (Math.random() - 0.5) * sd; this.pos[i * 3 + 1] = p.y + (Math.random() - 0.5) * sd; this.pos[i * 3 + 2] = p.z + (Math.random() - 0.5) * sd;
      this.vel[i * 3] = r * Math.cos(a) * s; this.vel[i * 3 + 1] = Math.abs(z) * s * (0.4 + up) + up * s * 0.5; this.vel[i * 3 + 2] = r * Math.sin(a) * s;
      const j = 0.8 + Math.random() * 0.4;
      this.base[i * 3] = c.r * j; this.base[i * 3 + 1] = c.g * j; this.base[i * 3 + 2] = c.b * j;
      this.max[i] = this.life[i] = (o.life || 0.7) * (0.6 + Math.random() * 0.6); this.grav[i] = o.gravity == null ? 6 : o.gravity;
    }
    this.live = Math.max(this.live, 1.5);
  }
  update(dt) {
    if (this.live <= 0) return;
    this.live -= dt;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.max[i]), o = i * 3;
      if (this.life[i] <= 0) { this.pos[o + 1] = -999; continue; }
      this.vel[o + 1] -= this.grav[i] * dt; this.vel[o] *= 1 - 1.2 * dt; this.vel[o + 2] *= 1 - 1.2 * dt;
      this.pos[o] += this.vel[o] * dt; this.pos[o + 1] += this.vel[o + 1] * dt; this.pos[o + 2] += this.vel[o + 2] * dt;
      this.col[o] = this.base[o] * k; this.col[o + 1] = this.base[o + 1] * k; this.col[o + 2] = this.base[o + 2] * k;
      this.live = Math.max(this.live, 0.1);
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.color.needsUpdate = true;
  }
}

/* ═══════════════════════════════ 관중 ═══════════════════════════════
 *  seats = [{ x, y, z, ry, s }] 자리마다 한 사람. cheer(1) 하면 한동안 펄쩍펄쩍 뛴다.                            */
const SHIRTS = [0xff4d5e, 0x2f8bff, 0x27c46b, 0xffb020, 0xff6fae, 0x8a5cff, 0x19c3c3, 0xffffff, 0xff7a3c, 0x4a5a70];
const SKINS = [0xffe0c4, 0xf8cfa8, 0xeab98c, 0xd9a273, 0xffe8d2];
export class Crowd {
  constructor(seats, o = {}) {
    const n = this.n = seats.length; this.seats = seats; this.excite = 0; this.t = 0; this.wave = 0; this.every = o.every || 1;
    const lite = !!o.lite;                              // 사람이 아주 많은 관중석은 모양을 단순하게
    const body = new THREE.CapsuleGeometry(0.17, 0.3, lite ? 2 : 3, lite ? 6 : 8); body.translate(0, 0.34, 0);
    // 머리(살색) + 머리카락(어두운 색) + 번쩍 든 두 팔 — 꼭짓점 색으로 구워 한 번에 그린다
    const hair = new THREE.SphereGeometry(0.165, lite ? 7 : 10, lite ? 4 : 6, 0, Math.PI * 2, 0, Math.PI * 0.5);
    const armG = (x, rz) => placed(new THREE.CapsuleGeometry(0.042, 0.34, lite ? 1 : 2, lite ? 4 : 6), x, 0.74, 0, 0, 0, rz);
    const head = mergeGeos([{ g: placed(new THREE.SphereGeometry(0.15, lite ? 7 : 10, lite ? 5 : 8), 0, 0.8, 0), color: 0xffffff }, { g: placed(hair, 0, 0.815, -0.015, -0.25), color: 0x3a2a22 },
      { g: armG(-0.3, 0.75), color: 0xffffff }, { g: armG(0.3, -0.75), color: 0xffffff }]);
    this.bodies = new THREE.InstancedMesh(body, new THREE.MeshLambertMaterial({ color: 0xffffff }), n); this.heads = new THREE.InstancedMesh(head, new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true }), n);
    this.group = new THREE.Group(); this.group.add(this.bodies, this.heads);
    const c = new THREE.Color(); this.ph = new Float32Array(n); this.sp = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      this.bodies.setColorAt(i, c.set(SHIRTS[(Math.random() * SHIRTS.length) | 0]));
      this.heads.setColorAt(i, c.set(SKINS[(Math.random() * SKINS.length) | 0]));
      this.ph[i] = Math.random() * 6.283; this.sp[i] = 2.2 + Math.random() * 1.6;
    }
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3();
    this.bodies.frustumCulled = false; this.heads.frustumCulled = false;
    this.update(0, 0);
  }
  cheer(a = 1) { this.excite = Math.max(this.excite, a); }
  update(dt, fx = 1) {
    this.t += dt; this.excite = Math.max(0, this.excite - dt * 0.45);
    if (this.every > 1) { this._skip = ((this._skip || 0) + 1) % this.every; if (this._skip) return; }      // 큰 관중석은 몇 프레임에 한 번만 움직인다
    const ex = this.excite, S = this.seats;
    for (let i = 0; i < this.n; i++) {
      const s = S[i], k = s.s || 1, b = Math.abs(Math.sin(this.t * this.sp[i] * (1 + ex * 0.8) + this.ph[i]));
      const y = s.y + b * (0.025 + 0.24 * ex) * fx;
      this._e.set(0, (s.ry || 0) + Math.sin(this.t * 1.3 + this.ph[i]) * 0.12, Math.sin(this.t * this.sp[i] * 0.5 + this.ph[i]) * (0.04 + 0.08 * ex));
      this._q.setFromEuler(this._e); this._p.set(s.x, y, s.z); this._s.set(k, k * (1 + b * 0.04 * ex), k);
      this._m.compose(this._p, this._q, this._s);
      this.bodies.setMatrixAt(i, this._m); this.heads.setMatrixAt(i, this._m);
    }
    this.bodies.instanceMatrix.needsUpdate = true; this.heads.instanceMatrix.needsUpdate = true;
  }
}
