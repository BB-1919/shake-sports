/* ═══════════════════════════════════════════════════════════════════════════════
 *  remote.js — 폰을 리모컨처럼 쓰는 공용 모듈 (흔들흔들 스포츠)
 *
 *  ── 다른 게임이 쓰는 법 (패드 = 게임 화면 쪽 · 5줄) ──────────────────────────────
 *  1) import { RemoteHost } from '../remote.js';
 *  2) const remote = new RemoteHost({ game: 'bowling' }); remote.open();            // 4자리 방을 연다(끊기면 3번까지 다시 이음)
 *  3) remote.mountLink(document.querySelector('#link'));                            // 방 번호 · QR · 이어진 폰 목록을 그려 준다
 *  4) remote.setUI({ hint: '꾹 누르고 던져요', buttons: [{ id: 'throw', label: '던지기', hold: true }], detect: ['tilt'], stream: true }); remote.setTurn(1);
 *  5) remote.on('release', e => 던지기(e.player, e.power, e.twist)); remote.enableTouch(canvas);   // 폰이 없으면 손가락 밀기가 같은 사건으로 온다
 *
 *  폰 쪽은 controller.html 하나가 모든 게임에 그대로 쓰인다(이 파일의 RemotePhone · MotionSense · PhoneSensors).
 *  setUI 에 넣는 것: title · hint(할 일 글) · hintNoMotion(움직임을 못 읽는 폰에 보일 글) · wait(남의 차례 글) · buttons[{ id, label, sub, hold, disabled, color }] · icon · free(단추 없을 때 큰 글) · detect[받을 사건] · stream(원시값)
 *
 *  ── 오가는 것 ──────────────────────────────────────────────────────────────────
 *  · 잇기: WebRTC 데이터 채널(PeerJS). 확실한 채널(사건 · 화면 · 차례) 하나 + 순서 · 재전송을 끈 빠른 채널(원시값 · 지연 재기) 하나.
 *  · 신호 서버(PeerJS 무료 서버)로 가는 것은 방 번호와 WebRTC 연결 정보뿐. 이름 · 기기 정보는 보내지 않고, 게임 사건은 폰↔패드끼리만 오간다.
 *  · 폰이 판정해 보내는 사건: swing · tilt · lift · dip · shake · step · jump · land · squat · press · release
 *      공통 칸: player(1~4) · t(패드 시각 ms) · src('phone'|'touch')
 *      swing   { power 0~1, dir 'left'|'right'|'up'|'down', yaw -1~1(+ = 왼쪽으로), g(°/s 꼭짓점), a(m/s² 꼭짓점),
 *                vz(m/s · 휘두르는 동안 위(+) · 아래(−)로 움직인 빠르기 — 아래→위 = 회전 걸기 · 위→아래 = 깎아 치기),
 *                roll(°/s · 꼭짓점 둘레 팔 축 손목 돌림 · + = 위에서 봐 반시계 = 왼쪽으로) }
 *      release { id, held(ms), power 0~1, weak(너무 약함), twist(°/s · + = 왼쪽으로 휨), g, a }
 *      tilt    { dir 'left'|'right'|'fwd'|'back'|'center', lr(°), fb(°) }
 *  · 원시값 묶음 'raw'(게임이 stream:true 로 청했을 때 · 30Hz 이하): a(중력 뺀 가속) · r(회전 속도) · u(위쪽 방향) · tl[좌우°, 앞뒤°] · gm · am · ang
 * ═══════════════════════════════════════════════════════════════════════════════ */

export const VERSION = '1.0.0';
export const PROTOCOL = 1;

const CDN = {
  peer: 'https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js',
  qr: 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js',
};
const PEER_PREFIX = 'heundeul-sports-v1-';   // 방 번호 앞에 붙는 이름표(다른 서비스의 번호와 안 겹치게)
const FAST_ID = 100;                          // 빠른 채널 번호(양쪽이 같은 번호로 만든다)
const HAS_WIN = typeof window !== 'undefined';
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);
const DEG = 180 / Math.PI;
const r1 = x => Math.round(x * 10) / 10;
const r2 = x => Math.round(x * 100) / 100;
const r3 = x => Math.round(x * 1000) / 1000;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vlen = a => Math.hypot(a[0], a[1], a[2]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vnorm = a => { const m = vlen(a); return m > 1e-9 ? [a[0] / m, a[1] / m, a[2] / m] : [0, 0, 1]; };
function qsFlag(name) { try { return HAS_WIN && new URLSearchParams(location.search).has(name); } catch (e) { return false; } }

class Emitter {
  constructor() { this._h = new Map(); }
  on(name, fn) { if (!this._h.has(name)) this._h.set(name, new Set()); this._h.get(name).add(fn); return () => this.off(name, fn); }
  off(name, fn) { const s = this._h.get(name); if (s) s.delete(fn); }
  emit(name, ...args) {
    const s = this._h.get(name);
    if (s) for (const fn of [...s]) { try { fn(...args); } catch (e) { console.error('[remote]', name, e); } }
    const any = this._h.get('*');
    if (any) for (const fn of [...any]) { try { fn(name, ...args); } catch (e) { console.error('[remote] *', e); } }
  }
}

const _scripts = new Map();
function loadScript(url, globalName) {
  if (globalName && window[globalName]) return Promise.resolve(window[globalName]);
  if (_scripts.has(url)) return _scripts.get(url);
  const p = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = url; s.async = true; s.crossOrigin = 'anonymous';
    s.onload = () => resolve(globalName ? window[globalName] : true);
    s.onerror = () => { _scripts.delete(url); s.remove(); reject(Object.assign(new Error('load'), { type: 'load' })); };
    document.head.appendChild(s);
  });
  _scripts.set(url, p);
  return p;
}
const wait = ms => new Promise(r => setTimeout(r, ms));

/* ═══════════════════════════════ 1. 움직임 판정 (폰 안에서) ═══════════════════════════════
 *  센서 값(가속 · 회전)을 넣으면 사건을 돌려준다. 화면 · 연결과 무관한 순수 계산이라 시험에서 그대로 돌린다.
 *  좌표: 폰 화면을 보고 오른쪽 = x, 위쪽 = y, 화면 밖으로 = z. 회전 속도 r = [x축, y축, z축] 둘레(°/s).
 *  아이폰은 가속 부호가 안드로이드와 반대라서 방향 센서와 견줘 스스로 맞춘다(accSign).            */
export const DEFAULT_SENSE = {
  // 휘두르기(단추 없이): 회전 속도가 swingStart 를 넘고 꼭짓점을 지나면 한 번
  swingStart: 250, swingEnd: 130, swingDrop: 0.88, swingMaxMs: 300, swingGapMs: 140, swingMinAcc: 6,
  swingFullGyro: 900,
  // 꾹 누르고 던지기: 손을 떼기 전 holdLookbackMs 안의 꼭짓점으로 세기를 잰다
  holdMinGyro: 200, holdMinAcc: 22, holdFullGyro: 720, holdLookbackMs: 700, releaseLagMs: 70, twistWindowMs: 160,
  // 기울기(°): tiltOn 을 넘으면 그쪽, tiltOff 아래로 오면 가운데
  tiltOn: 12, tiltOff: 7, tiltCalmGyro: 150,
  // 들기 · 내려치기(m/s · m)
  liftV: 1.15, liftD: 0.2, dipV: 1.5, dipD: 0.22,
  // 흔들기 · 걸음 · 뛰기 · 앉기
  shakeAcc: 12, stepAcc: 1.4, stepGapMs: 260, jumpFree: 3.0, jumpMs: 100, squatD: 0.16,
  // 기준 자세 맞추기
  calMs: 2000, calGyro: 40, calAcc: 1.8,
  rawHz: 30,
};
const KID_SCALE = { swingStart: 0.84, swingFullGyro: 0.62, holdMinGyro: 0.8, holdMinAcc: 0.8, holdFullGyro: 0.65 };
/* 가속 꼭짓점을 «팔 길이 0.6m 로 휘두른 회전 속도(°/s)»로 바꿔 본 값 — 돌리지 않고 앞으로 내지르는 동작도 세기로 쳐 준다 */
const gyroEq = a => 57.3 * Math.sqrt(Math.max(0, a) / 0.6);

class Ring {
  constructor(n) {
    this.n = n; this.i = 0; this.len = 0;
    this.a = Array.from({ length: n }, () => ({ t: 0, gm: 0, am: 0, av: 0, yaw: 0, w: [0, 0, 0], f: [0, 0, 0], u: [0, 0, 1] }));
  }
  push() { const o = this.a[this.i]; this.i = (this.i + 1) % this.n; if (this.len < this.n) this.len++; return o; }
  /* 최신 것부터 거꾸로. fn 이 false 를 돌려주면 멈춘다. */
  back(fn) { for (let k = 0; k < this.len; k++) { if (fn(this.a[(this.i - 1 - k + this.n * 2) % this.n]) === false) break; } }
}

export class MotionSense {
  constructor(opts = {}) {
    this.base0 = Object.assign({}, DEFAULT_SENSE, opts.cfg || {});
    this.kid = !!opts.kid;
    this.accSign = opts.accSign || 1;
    this.signLocked = !!opts.signLocked;
    this.screenAngle = 0;
    this.detect = new Set(opts.detect || []);
    this.stream = !!opts.stream;
    this.onEvent = opts.onEvent || (() => {});
    this.onRaw = opts.onRaw || null;
    this._applyCfg();
    this.reset();
  }
  _applyCfg() {
    const c = Object.assign({}, this.base0);
    if (this.kid) for (const k in KID_SCALE) c[k] = c[k] * KID_SCALE[k];
    this.cfg = c;
  }
  setKid(on) { this.kid = !!on; this._applyCfg(); }
  setDetect(list) { this.detect = new Set(list || []); }
  reset() {
    this.t = 0; this._lastT = null; this.n = 0;
    this.u = [0, 0, 1]; this.lin = [0, 0, 0]; this.w = [0, 0, 0]; this.f = [0, 0, 9.81];
    this.gm = 0; this.gmRaw = 0; this.am = 0; this.av = 0; this.yaw = 0;
    this.vz = 0; this.dz = 0;
    this.bias = [0, 0, 0];
    this.hzReported = 0; this.hzMeasured = 0; this._dtAvg = 0;
    this.hasGyro = false; this.hasLinear = false;
    this.calibrated = false; this._cal = null;
    this.base = { u: [0, 0, 1], lr: 0, fb: 0 };
    this.tilt = { lr: 0, fb: 0, zone: 'center' };
    this._buf = new Ring(192);
    this._sw = { state: 0, blockUntil: 0 };
    this._hold = null;
    this._lift = { up: false, down: false };
    this._shake = { n: 0, last: null, lastT: 0, firstT: 0, sum: 0, fired: 0 };
    this._step = { hp: 0, lp: 0, low: true, lastT: -1e9, trough: 0 };
    this._jump = { free: 0, air: false, t0: 0, push: 0, lastAir: -1e9 };
    this._squat = { armed: true };
    this._rawAcc = { n: 0, a: [0, 0, 0], r: [0, 0, 0], lastT: 0 };
    this._signAcc = { n: 0, s: 0 };
    this._calEma = { u: [0, 0, 1], r: [0, 0, 0], n: 0 };
    this.gyroMap = 0;            // 회전 값의 축 · 부호 맞춤(0 = 보통). 중력 방향이 도는 것과 견줘 스스로 고른다
    this._gm = { prev: null, err: [0, 0, 0, 0], turn: 0, n: 0 };
  }
  /* 기기가 주는 회전 값(alpha · beta · gamma)을 폰 좌표 [x, y, z] 둘레 회전으로 바꾼다.
     지금 브라우저들은 alpha = x, beta = y, gamma = z 로 준다(0). 다르게 주는 기기를 만나면 1~3 으로 스스로 바뀐다 */
  _mapGyro(r, m) {
    switch (m) {
      case 1: return [-r[0], -r[1], -r[2]];
      case 2: return [r[1], r[2], r[0]];
      case 3: return [-r[1], -r[2], -r[0]];
      default: return [r[0], r[1], r[2]];
    }
  }
  /* 중력 방향(u)은 폰이 돌면 du/dt = -ω×u 로 움직인다. 네 가지 맞춤 가운데 이 식에 가장 잘 맞는 것을 고른다 */
  _gyroCheck(uNow, rb, dts) {
    const K = this._gm;
    if (K.prev && dts > 0.002 && dts < 0.05) {
      const du = [uNow[0] - K.prev[0], uNow[1] - K.prev[1], uNow[2] - K.prev[2]], mag = vlen(du);
      if (mag > 0.004 && mag < 0.6) {
        for (let m = 0; m < 4; m++) {
          const w = this._mapGyro(rb, m), c = cross([w[0] / DEG, w[1] / DEG, w[2] / DEG], K.prev);
          K.err[m] += (du[0] + c[0] * dts) ** 2 + (du[1] + c[1] * dts) ** 2 + (du[2] + c[2] * dts) ** 2;
        }
        K.turn += mag; K.n++;
        if (K.turn > 1.0 && K.n > 25) {                 // 1라디안(57°)쯤 돌았으면 판정
          let best = 0; for (let m = 1; m < 4; m++) if (K.err[m] < K.err[best]) best = m;
          if (best !== this.gyroMap && K.err[best] < K.err[this.gyroMap] * 0.5) { this.gyroMap = best; this._fire('gyromap', { map: best }); }
          K.err = [0, 0, 0, 0]; K.turn = 0; K.n = 0;
        }
      }
    }
    K.prev = uNow.slice();
  }

  /* 화면이 돌아간 각도(0 · 90 · 180 · 270) — 기울기의 «좌우 · 앞뒤»를 화면 기준으로 잡는다 */
  setScreenAngle(a) { this.screenAngle = ((Math.round((a || 0) / 90) * 90) % 360 + 360) % 360; }
  _axes() {
    switch (this.screenAngle) {
      case 90: return [[0, -1, 0], [1, 0, 0]];
      case 180: return [[-1, 0, 0], [0, -1, 0]];
      case 270: return [[0, 1, 0], [-1, 0, 0]];
      default: return [[1, 0, 0], [0, 1, 0]];
    }
  }
  _tiltOf(u) {
    const [sx, sy] = this._axes();
    return { lr: Math.asin(clamp(-dot(u, sx), -1, 1)) * DEG, fb: Math.asin(clamp(dot(u, sy), -1, 1)) * DEG };
  }

  /* 방향 센서(beta · gamma)로 «위쪽»을 알아내 가속 부호가 뒤집힌 기기(아이폰)를 가려낸다 */
  orientationHint(beta, gamma) {
    if (this.signLocked || beta == null || gamma == null || !this._gRaw) return;
    const b = beta / DEG, g = gamma / DEG;
    const up = [-Math.cos(b) * Math.sin(g), Math.sin(b), Math.cos(b) * Math.cos(g)];
    const m = vlen(this._gRaw);
    if (m < 8 || m > 11.6 || this.gmRaw > 60) return;
    const S = this._signAcc;
    S.s += dot(this._gRaw, up) / m; S.n++;
    if (S.n >= 12) {
      const avg = S.s / S.n;
      if (Math.abs(avg) > 0.6) { const sg = avg > 0 ? 1 : -1; if (sg !== this.accSign) this._resnap = true; this.accSign = sg; this.signLocked = true; }
      S.n = 0; S.s = 0;
    }
  }

  startCalibration(ms) { this.calibrated = false; this._cal = { need: ms || this.cfg.calMs, got: 0, lastP: -1 }; this._calEma.n = 0; }
  cancelCalibration() { this._cal = null; }

  /* 센서 값 하나 넣기. s = { t(ms), dt(보고된 간격 ms), g:[x,y,z](가속+중력), a:[x,y,z]|null(중력 뺀 가속), r:[x,y,z]|null(회전 °/s) } */
  feed(s) {
    const c = this.cfg, t = s.t;
    let dt = this._lastT == null ? (s.dt || 16.7) : t - this._lastT;
    if (!(dt > 0)) dt = s.dt || 16.7;
    if (dt > 120) dt = 120;
    this._lastT = t; this.t = t; this.n++;
    if (s.dt > 0) this.hzReported = 1000 / s.dt;
    this._dtAvg = this._dtAvg ? this._dtAvg * 0.95 + dt * 0.05 : dt;
    this.hzMeasured = 1000 / this._dtAvg;
    const dts = dt / 1000;

    this._gRaw = s.g;
    const sg = this.accSign;
    const g = [s.g[0] * sg, s.g[1] * sg, s.g[2] * sg];
    const rRaw = s.r || null;
    this.hasGyro = !!rRaw;
    const rb = rRaw ? [rRaw[0] - this.bias[0], rRaw[1] - this.bias[1], rRaw[2] - this.bias[2]] : null;
    this.gmRaw = rRaw ? vlen(rRaw) : 0;

    // 위쪽 방향(u)과 중력 뺀 가속(lin)
    let lin;
    if (s.a) {
      this.hasLinear = true;
      lin = [s.a[0] * sg, s.a[1] * sg, s.a[2] * sg];
      const gv = [g[0] - lin[0], g[1] - lin[1], g[2] - lin[2]], m = vlen(gv);
      if (m > 6 && m < 13.5) {
        const k = this.n < 3 || this._resnap ? 1 : 0.5, um = [gv[0] / m, gv[1] / m, gv[2] / m];
        if (rb && !this._resnap) this._gyroCheck(um, rb, dts); else this._gm.prev = null;
        this.u = vnorm([this.u[0] + (um[0] - this.u[0]) * k, this.u[1] + (um[1] - this.u[1]) * k, this.u[2] + (um[2] - this.u[2]) * k]);
      }
    } else {
      this.hasLinear = false;
      const m0 = vlen(g);
      if (this.n < 3 || this._resnap || (this.gmRaw < 60 && Math.abs(m0 - 9.81) < 1.2 && dot(this.u, g) < 0)) this.u = vnorm(g);   // 처음 · 부호가 바뀐 때 · 거꾸로 잡힌 때는 바로 맞춘다
      if (rb) {              // 회전으로 먼저 돌리고(du/dt = -ω×u) — 한 칸에 크게 도는 30Hz 기기도 맞게, 작은 걸음 대신 그 각도만큼 통째로 돌린다
        const w0 = this._mapGyro(rb, this.gyroMap), wr = [w0[0] / DEG, w0[1] / DEG, w0[2] / DEG], wl = vlen(wr), th = wl * dts;
        if (th > 1e-6) {
          const k = [-wr[0] / wl, -wr[1] / wl, -wr[2] / wl], u = this.u, kx = cross(k, u), kd = dot(k, u), c0 = Math.cos(th), s0 = Math.sin(th);
          this.u = vnorm([u[0] * c0 + kx[0] * s0 + k[0] * kd * (1 - c0), u[1] * c0 + kx[1] * s0 + k[1] * kd * (1 - c0), u[2] * c0 + kx[2] * s0 + k[2] * kd * (1 - c0)]);
        }
      }
      const m = vlen(g);     // 가만히 있을 때만 가속으로 천천히 바로잡는다
      if (Math.abs(m - 9.81) < 1.2 && this.gmRaw < 200) {
        const k = clamp01(dt / 300);
        this.u = vnorm([this.u[0] + (g[0] / m - this.u[0]) * k, this.u[1] + (g[1] / m - this.u[1]) * k, this.u[2] + (g[2] / m - this.u[2]) * k]);
      }
      lin = [g[0] - this.u[0] * 9.81, g[1] - this.u[1] * 9.81, g[2] - this.u[2] * 9.81];
    }
    this._resnap = false;
    const w = rb ? this._mapGyro(rb, this.gyroMap) : [0, 0, 0];
    this.lin = lin; this.w = w; this.f = g;
    this.am = vlen(lin);
    this.gm = rRaw ? vlen(w) : gyroEq(this.am - 12);  // 자이로가 없는 기기는 가속으로 어림(걸을 때 팔 흔들림 12m/s² 은 뺀다)
    this.av = dot(lin, this.u);                        // 위아래 가속(+ = 위로)
    this.yaw = dot(w, this.u);                         // 세로축 둘레 회전(+ = 위에서 봐 반시계 = 왼쪽으로)
    this.vz = (this.vz + this.av * dts) * Math.exp(-dts / 0.55);
    this.dz = (this.dz + this.vz * dts) * Math.exp(-dts / 0.9);

    const o = this._buf.push();
    o.t = t; o.gm = this.gm; o.am = this.am; o.av = this.av; o.yaw = this.yaw;
    o.w[0] = w[0]; o.w[1] = w[1]; o.w[2] = w[2];
    o.f[0] = g[0]; o.f[1] = g[1]; o.f[2] = g[2];
    o.u[0] = this.u[0]; o.u[1] = this.u[1]; o.u[2] = this.u[2];

    if (this._cal) this._calStep(dt, rRaw);
    this._tiltStep(dt);
    const D = this.detect;
    if (D.has('swing')) this._swingStep(t, dt);
    if (this._hold) this._holdStep(t);
    if (D.has('lift') || D.has('dip')) this._liftStep(t);
    if (D.has('shake')) this._shakeStep(t);
    if (D.has('step')) this._stepStep(t, dts);
    if (D.has('jump') || D.has('squat')) this._jumpStep(t, dt);
    if (D.has('squat')) this._squatStep(t);
    if (this.stream && this.onRaw) this._rawStep(t, lin, w);
  }

  _fire(name, data, t) { this.onEvent(name, data, t == null ? this.t : t); }

  /* ── 기준 자세: «폰을 앞으로 들고 가만히» 2초 ── */
  _calStep(dt, rRaw) {
    const C = this._cal, c = this.cfg, E = this._calEma;
    const still = this.gmRaw < c.calGyro && this.am < c.calAcc;
    if (still) {
      C.got += dt;
      const k = E.n === 0 ? 1 : clamp01(dt / 400);
      for (let i = 0; i < 3; i++) { E.u[i] += (this.u[i] - E.u[i]) * k; if (rRaw) E.r[i] += (rRaw[i] - E.r[i]) * k; }
      E.n++;
    } else {
      C.got = Math.max(0, C.got - dt * 2);
      if (C.got === 0) E.n = 0;
    }
    const p = Math.round(clamp01(C.got / C.need) * 20);
    if (p !== C.lastP) { C.lastP = p; this._fire('calprogress', { p: p / 20, still }); }
    if (C.got >= C.need) {
      this._cal = null;
      this.base.u = vnorm(E.u);
      const tl = this._tiltOf(this.base.u);
      this.base.lr = tl.lr; this.base.fb = tl.fb;
      if (rRaw && vlen(E.r) < 6) this.bias = E.r.slice();
      this.tilt = { lr: 0, fb: 0, zone: 'center' };
      this.vz = 0; this.dz = 0;
      this.calibrated = true;
      this._fire('calibrated', { hz: Math.round(this.hzMeasured), sign: this.accSign, gyro: this.hasGyro, linear: this.hasLinear });
    }
  }

  /* ── 기울기: 기준 자세에서 좌우 · 앞뒤로 몇 도 ── */
  _tiltStep(dt) {
    const c = this.cfg, T = this.tilt;
    if (this.gm > c.tiltCalmGyro) return;             // 세게 움직이는 동안은 멈춰 둔다
    const tl = this._tiltOf(this.u), k = clamp01(dt / 70);
    T.lr += (tl.lr - this.base.lr - T.lr) * k;
    T.fb += (tl.fb - this.base.fb - T.fb) * k;
    if (!this.detect.has('tilt')) return;
    let z = T.zone;
    const alr = Math.abs(T.lr), afb = Math.abs(T.fb);
    if (z === 'center') {
      if (alr >= c.tiltOn && alr >= afb) z = T.lr > 0 ? 'right' : 'left';
      else if (afb >= c.tiltOn) z = T.fb > 0 ? 'back' : 'fwd';
    } else if ((z === 'left' || z === 'right') && alr < c.tiltOff) z = 'center';
    else if ((z === 'fwd' || z === 'back') && afb < c.tiltOff) z = 'center';
    else if (z === 'left' && T.lr >= c.tiltOn) z = 'right';
    else if (z === 'right' && T.lr <= -c.tiltOn) z = 'left';
    if (z !== T.zone) { T.zone = z; this._fire('tilt', { dir: z, lr: r1(T.lr), fb: r1(T.fb) }); }
  }

  _power(g, gMin, gFull) { return clamp01((g - gMin) / (gFull - gMin)); }

  /* ── 휘두르기(단추 없이): 꼭짓점을 지난 바로 그때 한 번 ── */
  _swingStep(t, dt) {
    const c = this.cfg, S = this._sw, gm = this.gm, am = this.am;
    if (S.state === 0) {
      if (t < S.blockUntil || gm < c.swingStart) return;
      S.state = 1; S.t0 = t; S.gPeak = gm; S.tPeak = t; S.aPeak = am; S.yawTurn = 0; S.turn = 0; S.dv = 0;
      let tl = t;
      this._buf.back(o => {                           // 시작 직전 150ms 도 같이 본다
        if (t - o.t > 150) return false;
        if (o.t === t) return true;
        if (o.am > S.aPeak) S.aPeak = o.am;
        S.dv += o.av * clamp((tl - o.t) / 1000, 0.004, 0.05); tl = o.t;      // 위아래 속도는 실제 간격으로(30Hz 기기에서 반으로 줄지 않게)
        S.yawTurn += o.yaw * 0.0167; S.turn += o.gm * 0.0167;
        return true;
      });
    }
    if (S.state === 1) {
      const dts = dt / 1000;
      S.yawTurn += this.yaw * dts; S.turn += gm * dts; S.dv += this.av * dts;
      if (am > S.aPeak) S.aPeak = am;
      if (gm > S.gPeak) { S.gPeak = gm; S.tPeak = t; }
      const passed = gm < S.gPeak * c.swingDrop, long = t - S.t0 > c.swingMaxMs;
      if (passed || long) {
        if (S.aPeak >= c.swingMinAcc || S.gPeak >= c.swingStart * 1.6) {
          const yawFrac = S.turn > 1 ? clamp(S.yawTurn / S.turn, -1, 1) : 0;
          const dir = Math.abs(yawFrac) >= 0.45 ? (yawFrac > 0 ? 'left' : 'right') : (S.dv >= 0 ? 'up' : 'down');
          this._fire('swing', {
            power: r2(Math.max(0.05, this._power(Math.max(S.gPeak, 0.9 * gyroEq(S.aPeak)), c.swingStart, c.swingFullGyro))),
            dir, yaw: r2(yawFrac), g: Math.round(S.gPeak), a: r1(S.aPeak), turn: Math.round(S.turn), vz: r1(S.dv), roll: this._swingRoll(S.tPeak, t),
          }, S.tPeak);
        }
        S.state = 2;
      }
    } else if (S.state === 2) {
      if (gm < c.swingEnd) { S.state = 0; S.blockUntil = t + c.swingGapMs; }
      else if (t - S.tPeak > 900) { S.state = 0; S.blockUntil = t + c.swingGapMs; }
    }
  }

  /* 휘두를 때 손목 돌림: 꼭짓점 앞뒤 «중력 뺀 가속»의 평균 방향 = 손 → 어깨(팔 축 · 꼭짓점에서는 원 운동의 안쪽 힘이 거의 전부).
     그 팔 축을 수평으로 눕힌 방향 둘레의 회전(°/s) 평균 — 수평으로 휘두르는 회전(세로축 둘레)은 여기에 안 섞인다. 꼭짓점 90ms 앞 ~ 지금 */
  _swingRoll(tPeak, tEnd) {
    if (!this.hasGyro) return 0;
    const ax = [0, 0, 0], um = [0, 0, 0]; let an = 0;
    this._buf.back(o => { if (o.t > tPeak + 70) return true; if (o.t < tPeak - 70) return false; for (let i = 0; i < 3; i++) { ax[i] += o.f[i] - o.u[i] * 9.81; um[i] += o.u[i]; } an++; return true; });
    if (!an || vlen(ax) / an < 6) return 0;
    const u = vnorm(um), k = dot(ax, u), ah = [ax[0] - u[0] * k, ax[1] - u[1] * k, ax[2] - u[2] * k];
    if (vlen(ah) < vlen(ax) * 0.4) return 0;                 // 팔이 거의 위아래로 서 있다(서브 따위) — 못 잰다
    const axis = vnorm(ah);
    let tw = 0, n = 0;
    this._buf.back(o => { if (o.t > tEnd) return true; if (o.t < tPeak - 90) return false; tw += dot(o.w, axis); n++; return true; });
    return n ? Math.round(tw / n) : 0;
  }

  /* ── 꾹 누르고 던지기: press() 로 시작, release() 뒤 조금(70ms) 더 보고 세기 · 비틀림을 잰다 ── */
  press(id, t) {
    t = t == null ? this.t : t;
    this._hold = { id, t0: t, u0: this.u.slice(), tRel: null };
    this._fire('press', { id }, t);
  }
  release(id, t) {
    t = t == null ? this.t : t;
    const H = this._hold;
    if (!H || (id != null && H.id !== id)) { this._fire('release', { id, held: 0, power: 0, weak: true, twist: 0, g: 0, a: 0, noMotion: this.n === 0 }, t); return; }
    H.tRel = t;
    if (this.n === 0 || t - this._lastT > 400) this._holdFinish();   // 센서가 안 들어오는 기기
  }
  get holding() { return !!(this._hold && this._hold.tRel == null); }
  /* 누르고 있는 동안: 처음 자세에서 몇 도 벗어났나(패드에서 공이 뒤로 당겨지는 그림에 쓴다) */
  holdAngle() { const H = this._hold; return H ? Math.acos(clamp(dot(this.u, H.u0), -1, 1)) * DEG : 0; }
  _holdStep(t) { const H = this._hold; if (H.tRel != null && t - H.tRel >= this.cfg.releaseLagMs) this._holdFinish(); }
  _holdFinish() {
    const H = this._hold, c = this.cfg; this._hold = null;
    const tRel = H.tRel, tEnd = tRel + c.releaseLagMs, tStart = Math.max(H.t0 - 30, tRel - c.holdLookbackMs);
    let gPeak = 0, tg = tRel, aPeak = 0, turn = 0, n = 0, prevT = null;
    this._buf.back(o => {
      if (o.t > tEnd) return true;
      if (o.t < tStart) return false;
      n++;
      if (o.gm > gPeak) { gPeak = o.gm; tg = o.t; }
      if (o.am > aPeak) aPeak = o.am;
      if (prevT != null) turn += o.gm * (prevT - o.t) / 1000;
      prevT = o.t;
      return true;
    });
    // 팔 축: 꼭짓점 앞뒤의 힘(가속+중력) 평균 방향 = 손에서 어깨 쪽
    const ax = [0, 0, 0]; let an = 0;
    this._buf.back(o => {
      if (o.t > tg + 70) return true;
      if (o.t < tg - 70) return false;
      ax[0] += o.f[0]; ax[1] += o.f[1]; ax[2] += o.f[2]; an++;
      return true;
    });
    const axis = an && vlen(ax) / an > 4 ? vnorm(ax) : this.u;
    // 세기는 팔 축 둘레 비틀림을 뺀 «휘두른 회전»의 꼭짓점으로 잰다(손목을 비튼다고 공이 빨라지지 않게)
    if (this.hasGyro) {
      let gSwing = 0;
      this._buf.back(o => {
        if (o.t > tEnd) return true;
        if (o.t < tStart) return false;
        const k = dot(o.w, axis), sw = Math.hypot(o.w[0] - axis[0] * k, o.w[1] - axis[1] * k, o.w[2] - axis[2] * k);
        if (sw > gSwing) gSwing = sw;
        return true;
      });
      gPeak = gSwing;
    }
    // 손목 비틀림: 손을 떼기 직전의 팔 축 둘레 회전(°/s) — + = 위에서 봐 반시계 = 왼쪽으로 휨
    let tw = 0, tn = 0;
    this._buf.back(o => {
      if (o.t > tRel + 20) return true;
      if (o.t < tRel - c.twistWindowMs) return false;
      tw += dot(o.w, axis); tn++;
      return true;
    });
    const twist = tn ? tw / tn : 0;
    const gEff = Math.max(gPeak, aPeak >= c.holdMinAcc ? gyroEq(aPeak) : 0);   // 걸을 때 팔 흔들림(가속 15~18)은 세기로 안 친다
    const weak = gEff < c.holdMinGyro;
    this._fire('release', {
      id: H.id, held: Math.round(tRel - H.t0), weak, noMotion: n === 0,
      power: weak ? 0 : r2(Math.max(0.05, this._power(gEff, c.holdMinGyro, c.holdFullGyro))),
      twist: Math.round(twist), g: Math.round(gPeak), a: r1(aPeak), turn: Math.round(turn),
    }, tRel);
  }

  /* ── 위로 들기(lift) · 아래로 내려치기(dip): 위아래 속도와 움직인 높이 어림 ── */
  _liftStep(t) {
    const c = this.cfg, L = this._lift;
    if (!L.up && this.vz > c.liftV && this.dz > c.liftD) { L.up = true; if (this.detect.has('lift')) this._fire('lift', { power: r2(clamp01(this.vz / 3)), v: r1(this.vz), d: r2(this.dz) }); }
    else if (L.up && this.vz < 0.3) L.up = false;
    if (!L.down && this.vz < -c.dipV && this.dz < -c.dipD) { L.down = true; if (this.detect.has('dip')) this._fire('dip', { power: r2(clamp01(-this.vz / 5)), v: r1(this.vz), d: r2(this.dz) }); }
    else if (L.down && this.vz > -0.3) L.down = false;
  }

  /* ── 흔들기: 0.8초 안에 방향이 4번 넘게 뒤집히는 센 가속 ── */
  _shakeStep(t) {
    const c = this.cfg, K = this._shake;
    if (this.am < c.shakeAcc) { if (t - K.lastT > 500) { K.n = 0; K.last = null; } return; }
    const d = vnorm(this.lin);
    if (K.last && dot(d, K.last) < -0.3 && t - K.lastT > 40) {
      if (K.n === 0) { K.firstT = t; K.sum = 0; }
      K.n++; K.sum += this.am; K.last = d; K.lastT = t;
      if (K.n >= 4 && t - K.firstT < 900 && t - K.fired > 300) {
        K.fired = t; this._fire('shake', { power: r2(clamp01((K.sum / K.n - c.shakeAcc) / 25)), n: K.n });
        K.n = 2; K.firstT = t; K.sum = this.am * 2;
      } else if (t - K.firstT >= 900) { K.n = 1; K.firstT = t; K.sum = this.am; }
    } else if (!K.last) { K.last = d; K.lastT = t; }
  }

  /* ── 걸음: 위아래 가속이 한 번 내려갔다가 문턱을 넘어 올라올 때 ── */
  _stepStep(t, dts) {
    const c = this.cfg, P = this._step;
    P.lp += (this.av - P.lp) * clamp01(dts / 1.0);          // 느린 흐름(치우침)
    const hp = this.av - P.lp;
    P.hp += (hp - P.hp) * clamp01(dts / 0.05);               // 잔떨림 덜기
    if (P.hp < -c.stepAcc * 0.4) { P.low = true; if (P.hp < P.trough) P.trough = P.hp; }
    if (P.low && P.hp > c.stepAcc && t - P.lastT > c.stepGapMs && this.gm < 320) {
      const gap = t - P.lastT;
      P.low = false; P.trough = 0; P.lastT = t;
      this._fire('step', { power: r2(clamp01((P.hp - c.stepAcc) / 8)), hz: gap < 2000 ? r1(1000 / gap) : 0 });
    }
  }

  /* ── 뛰기: 몸이 떠 있으면 힘(가속+중력)이 0 에 가깝다 ── */
  _jumpStep(t, dt) {
    const c = this.cfg, J = this._jump, fm = vlen(this.f);
    if (!J.air) {
      if (fm > J.push) J.push = fm; else J.push = Math.max(9.81, J.push - dt * 0.02);
      if (fm < c.jumpFree) { J.free += dt; if (J.free >= c.jumpMs) { J.air = true; J.t0 = t - J.free; if (this.detect.has('jump')) this._fire('jump', { power: r2(clamp01((J.push - 9.81) / 15)) }, J.t0); } }
      else J.free = 0;
    } else if (fm > 14 || t - J.t0 > 1200) {
      J.air = false; J.free = 0; J.push = 9.81; J.lastAir = t;
      if (this.detect.has('jump')) this._fire('land', { air: Math.round(t - J.t0) });
    }
  }

  /* ── 앉기: 뛰지 않고 몸이 0.16m 넘게 내려갔다가 멈출 때 ── */
  _squatStep(t) {
    const c = this.cfg, Q = this._squat, J = this._jump;
    if (Q.armed && this.dz < -c.squatD && this.vz > -0.12 && !J.air && t - J.lastAir > 600 && this.gm < 220) {
      Q.armed = false; this._fire('squat', { depth: r2(-this.dz) });
    } else if (!Q.armed && this.dz > -0.06) Q.armed = true;
  }

  /* ── 원시값 묶음: 30Hz 아래로 줄여(사이 값은 평균) 내보낸다 ── */
  _rawStep(t, lin, w) {
    const R = this._rawAcc;
    R.n++; for (let i = 0; i < 3; i++) { R.a[i] += lin[i]; R.r[i] += w[i]; }
    if (t - R.lastT < 1000 / this.cfg.rawHz - 1) return;
    const n = R.n;
    this.onRaw({
      a: [r2(R.a[0] / n), r2(R.a[1] / n), r2(R.a[2] / n)], r: [r1(R.r[0] / n), r1(R.r[1] / n), r1(R.r[2] / n)],
      u: [r3(this.u[0]), r3(this.u[1]), r3(this.u[2])], tl: [r1(this.tilt.lr), r1(this.tilt.fb)],
      gm: Math.round(this.gm), am: r1(this.am), ang: this._hold ? Math.round(this.holdAngle()) : 0, hold: this.holding ? 1 : 0,
    }, t);
    R.n = 0; R.a = [0, 0, 0]; R.r = [0, 0, 0]; R.lastT = t;
  }
}

/* ═══════════════════════════════ 2. 폰 센서 · 화면 켜 두기 ═══════════════════════════════ */
export function isAppleTouch() {
  if (!HAS_WIN) return false;
  const ua = navigator.userAgent || '';
  return /iP(hone|ad|od)/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export class PhoneSensors {
  constructor(sense) { this.sense = sense; this.count = 0; this.running = false; this._m = e => this._onMotion(e); this._o = e => this._onOrient(e); this._s = () => this._onScreen(); }
  static supported() { return HAS_WIN && 'DeviceMotionEvent' in window; }
  static needsPermission() { return HAS_WIN && typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function'; }
  /* 아이폰: 반드시 단추를 누른 그 순간에 불러야 한다(HTTPS 에서만 된다). 돌려주는 값: 'granted' | 'denied' | 'unsupported' | 'insecure' */
  static requestPermission() {
    if (HAS_WIN && window.isSecureContext === false) return Promise.resolve('insecure');      // http 주소에서는 폰이 센서 값을 주지 않는다(아이폰 · 안드로이드 모두)
    if (!PhoneSensors.supported()) return Promise.resolve('unsupported');
    const asks = [];
    try { if (typeof DeviceMotionEvent.requestPermission === 'function') asks.push(DeviceMotionEvent.requestPermission()); } catch (e) { asks.push(Promise.resolve('denied')); }
    try { if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') asks.push(DeviceOrientationEvent.requestPermission()); } catch (e) { /* 방향 센서는 없어도 된다 */ }
    if (!asks.length) return Promise.resolve('granted');
    return Promise.all(asks.map(p => Promise.resolve(p).catch(() => 'denied'))).then(rs => (rs[0] === 'granted' ? 'granted' : 'denied'));
  }
  start() {
    if (this.running) return;
    this.running = true;
    if (isAppleTouch() && !this.sense.signLocked) this.sense.accSign = -1;
    window.addEventListener('devicemotion', this._m);
    window.addEventListener('deviceorientation', this._o);
    window.addEventListener('orientationchange', this._s);
    if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', this._s);
    this._onScreen();
  }
  stop() {
    this.running = false;
    window.removeEventListener('devicemotion', this._m);
    window.removeEventListener('deviceorientation', this._o);
    window.removeEventListener('orientationchange', this._s);
    if (screen.orientation && screen.orientation.removeEventListener) screen.orientation.removeEventListener('change', this._s);
  }
  _onScreen() {
    let a = 0;
    if (screen.orientation && typeof screen.orientation.angle === 'number') a = screen.orientation.angle;
    else if (typeof window.orientation === 'number') a = window.orientation;
    this.sense.setScreenAngle(a);
  }
  _onMotion(e) {
    const g = e.accelerationIncludingGravity, a = e.acceleration, r = e.rotationRate;
    if (!g || g.x == null) return;
    this.count++;
    const n = now(); let t = e.timeStamp;
    if (!(t > 0) || Math.abs(t - n) > 2000) t = n;
    let iv = e.interval;
    if (iv > 0 && iv < 1) iv *= 1000;                 // 옛 아이폰은 초 단위로 준다
    this.sense.feed({
      t, dt: iv > 0 ? iv : 0,
      g: [g.x, g.y, g.z],
      a: a && a.x != null ? [a.x, a.y, a.z] : null,
      r: r && r.alpha != null ? [r.alpha, r.beta, r.gamma] : null,
    });
  }
  _onOrient(e) { if (e.beta != null) this.sense.orientationHint(e.beta, e.gamma); }
}

/* 화면 켜 두기(Wake Lock). on() 이 false 를 돌려주면 «자동 잠금 끄기» 안내를 띄운다. */
export class ScreenAwake {
  constructor() { this.lock = null; this.want = false; this.ok = false; this._v = () => { if (this.want && document.visibilityState === 'visible' && !this.lock) this.on(); }; }
  async on() {
    this.want = true;
    if (!this._bound) { this._bound = true; document.addEventListener('visibilitychange', this._v); }
    try {
      if (!('wakeLock' in navigator)) { this.ok = false; return false; }
      this.lock = await navigator.wakeLock.request('screen');
      this.lock.addEventListener('release', () => { this.lock = null; });
      this.ok = true;
    } catch (e) { this.ok = false; this.lock = null; }
    return this.ok;
  }
  off() { this.want = false; try { this.lock && this.lock.release(); } catch (e) { /* 이미 풀림 */ } this.lock = null; }
}

/* ═══════════════════════════════ 3. 연결(양쪽 공통 모양) ═══════════════════════════════
 *  Link: send(확실한 채널) · sendFast(빠른 채널 — 없으면 확실한 채널로) · close · 사건 'data'(글, 빠른채널인가) 'close'        */
class PeerLink extends Emitter {
  constructor(conn) {
    super();
    this.conn = conn; this.id = conn.peer; this.open = false; this.dead = false;
    this._dc = null; this._fastLocal = false; this._fastRemote = false;
    conn.on('open', () => { this.open = true; this._makeFast(); this.emit('open'); });
    conn.on('data', d => { if (d && d.k === '_fr') { this._fastRemote = true; return; } this.emit('data', d, false); });
    conn.on('close', () => this._closed());
    conn.on('error', e => this.emit('error', e));
    conn.on('iceStateChanged', st => { this.emit('ice', st); if (st === 'failed' || st === 'closed') this._closed(); });
  }
  get fast() { return this._fastLocal && this._fastRemote; }
  /* 순서 · 재전송을 끈 채널을 같은 연결 위에 하나 더 만든다(양쪽이 같은 번호로 만들면 따로 주고받을 것 없이 이어진다) */
  _makeFast() {
    try {
      const pc = this.conn.peerConnection;
      const dc = pc.createDataChannel('mg-fast', { negotiated: true, id: FAST_ID, ordered: false, maxRetransmits: 0 });
      dc.onopen = () => { this._fastLocal = true; this.send({ k: '_fr' }); };
      dc.onclose = () => { this._fastLocal = false; };
      dc.onmessage = ev => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; } this.emit('data', m, true); };
      this._dc = dc;
      if (dc.readyState === 'open') dc.onopen();
    } catch (e) { this._dc = null; }
  }
  send(obj) { if (!this.open || this.dead) return false; try { this.conn.send(obj); return true; } catch (e) { return false; } }
  sendFast(obj) {
    if (this.fast && this._dc.readyState === 'open') { try { this._dc.send(JSON.stringify(obj)); return true; } catch (e) { /* 아래로 */ } }
    return this.send(obj);
  }
  close() { if (this.dead) return; try { this.conn.close(); } catch (e) { /* 이미 닫힘 */ } this._closed(); }
  _closed() { if (this.dead) return; this.dead = true; this.open = false; this.emit('close'); }
}

/* 신호 서버로 가는 글에서 브라우저 종류 · 덧붙임 칸을 뺀다 — 방 번호와 연결 정보만 보낸다 */
function quietSignal(peer) {
  try {
    const s = peer.socket, send = s.send.bind(s);
    s.send = m => { try { if (m && m.payload) { delete m.payload.browser; delete m.payload.metadata; } } catch (e) { /* 그대로 보냄 */ } return send(m); };
  } catch (e) { /* 모양이 바뀐 판이면 건드리지 않는다 */ }
}

class PeerHostTransport extends Emitter {
  constructor(code) { super(); this.code = code; this.peer = null; this.ready = false; this._sigTries = 0; this._closing = false; }
  async start() {
    const Peer = await loadScript(CDN.peer, 'Peer');
    await new Promise((resolve, reject) => {
      let settled = false;
      const peer = this.peer = new Peer(PEER_PREFIX + this.code, { debug: 0 });
      quietSignal(peer);
      const to = setTimeout(() => { if (!settled) { settled = true; try { peer.destroy(); } catch (e) { /* 무시 */ } reject(Object.assign(new Error('timeout'), { type: 'timeout' })); } }, 12000);
      peer.on('open', () => { this.ready = true; this._sigTries = 0; this.emit('signal', true); if (!settled) { settled = true; clearTimeout(to); resolve(); } });
      peer.on('connection', conn => this.emit('link', new PeerLink(conn)));
      peer.on('disconnected', () => { this.ready = false; this.emit('signal', false); this._resignal(); });
      peer.on('close', () => { this.ready = false; if (!this._closing) this.emit('signal', false); });
      peer.on('error', e => {
        const type = (e && e.type) || 'error';
        if (!settled) { settled = true; clearTimeout(to); try { peer.destroy(); } catch (x) { /* 무시 */ } reject(Object.assign(new Error(type), { type })); return; }
        this.emit('error', type);
      });
    });
  }
  /* 신호 서버만 끊긴 경우: 3번까지 다시 붙는다(이미 이어진 폰은 그대로 간다) */
  _resignal() {
    if (this._closing || !this.peer || this.peer.destroyed) return;
    if (this._sigTries >= 3) { this.emit('signal-failed'); return; }
    const n = ++this._sigTries;
    setTimeout(() => { try { if (!this._closing && this.peer && !this.peer.destroyed && this.peer.disconnected) this.peer.reconnect(); } catch (e) { /* 다음 차례에 */ } }, 1500 * n);
  }
  stop() { this._closing = true; try { this.peer && this.peer.destroy(); } catch (e) { /* 무시 */ } this.peer = null; this.ready = false; }
}

class PeerPhoneTransport {
  constructor() { this.peer = null; }
  async _ensurePeer() {
    const Peer = await loadScript(CDN.peer, 'Peer');
    if (this.peer && !this.peer.destroyed && !this.peer.disconnected && this.peer.open) return this.peer;
    if (this.peer) { try { this.peer.destroy(); } catch (e) { /* 무시 */ } this.peer = null; }
    return new Promise((resolve, reject) => {
      let settled = false;
      const peer = new Peer(undefined, { debug: 0 });
      quietSignal(peer);
      const fail = type => { if (settled) return; settled = true; clearTimeout(to); try { peer.destroy(); } catch (e) { /* 무시 */ } reject(Object.assign(new Error(type), { type })); };
      const to = setTimeout(() => fail('timeout'), 9000);
      peer.on('open', () => { if (settled) return; settled = true; clearTimeout(to); this.peer = peer; resolve(peer); });
      peer.on('error', e => fail((e && e.type) || 'error'));
    });
  }
  async connect(code) {
    const peer = await this._ensurePeer();
    return new Promise((resolve, reject) => {
      let settled = false;
      const conn = peer.connect(PEER_PREFIX + code, { reliable: true, serialization: 'json', label: 'mg' });
      if (!conn) { reject(Object.assign(new Error('signal'), { type: 'signal' })); return; }
      const link = new PeerLink(conn);
      const done = (err) => {
        if (settled) return; settled = true; clearTimeout(to); peer.off('error', onErr);
        if (err) { try { conn.close(); } catch (e) { /* 무시 */ } reject(Object.assign(new Error(err), { type: err })); } else resolve(link);
      };
      const onErr = e => { const type = (e && e.type) || 'error'; done(type); };
      const to = setTimeout(() => done('timeout'), 9000);
      peer.on('error', onErr);
      link.on('open', () => done(null));
      link.on('close', () => done('closed'));
    });
  }
  stop() { try { this.peer && this.peer.destroy(); } catch (e) { /* 무시 */ } this.peer = null; }
}

/* 같은 기기의 두 창끼리 잇는 연습용 연결(주소에 ?mglocal 을 붙이면 켜진다 · 시험 · 혼자 해 보기) */
class LocalLink extends Emitter {
  constructor(bc, me, other) { super(); this.bc = bc; this.me = me; this.other = other; this.id = other; this.open = false; this.dead = false; this.fast = true; }
  _open() { this.open = true; this.emit('open'); }
  send(obj) { if (!this.open || this.dead) return false; this.bc.postMessage({ to: this.other, from: this.me, d: obj }); return true; }
  sendFast(obj) { if (!this.open || this.dead) return false; this.bc.postMessage({ to: this.other, from: this.me, d: obj, f: 1 }); return true; }
  close() { if (this.dead) return; try { this.bc.postMessage({ to: this.other, from: this.me, sys: 'bye' }); } catch (e) { /* 무시 */ } this._closed(); }
  _closed() { if (this.dead) return; this.dead = true; this.open = false; this.emit('close'); }
}
class LocalHostTransport extends Emitter {
  constructor(code) { super(); this.code = code; this.links = new Map(); this.ready = false; }
  async start() {
    this.bc = new BroadcastChannel('mg-local-' + this.code);
    this.bc.onmessage = ev => {
      const m = ev.data; if (!m || m.to !== 'host') return;
      let link = this.links.get(m.from);
      if (m.sys === 'hello') {
        if (link) link._closed();
        link = new LocalLink(this.bc, 'host', m.from); this.links.set(m.from, link);
        this.emit('link', link); this.bc.postMessage({ to: m.from, from: 'host', sys: 'ok' }); link._open();
        return;
      }
      if (!link) return;
      if (m.sys === 'bye') { this.links.delete(m.from); link._closed(); return; }
      if (m.d) link.emit('data', m.d, m.f === 1);
    };
    this.ready = true; this.emit('signal', true);
  }
  stop() { try { for (const l of this.links.values()) l.close(); this.bc && this.bc.close(); } catch (e) { /* 무시 */ } this.ready = false; }
}
class LocalPhoneTransport {
  constructor() { this.id = 'p' + Math.random().toString(36).slice(2, 8); }
  connect(code) {
    return new Promise((resolve, reject) => {
      const bc = new BroadcastChannel('mg-local-' + code);
      const link = new LocalLink(bc, this.id, 'host');
      const to = setTimeout(() => { bc.close(); reject(Object.assign(new Error('peer-unavailable'), { type: 'peer-unavailable' })); }, 1200);
      bc.onmessage = ev => {
        const m = ev.data; if (!m || m.to !== this.id) return;
        if (m.sys === 'ok') { clearTimeout(to); link._open(); resolve(link); return; }
        if (m.sys === 'bye') { link._closed(); bc.close(); return; }
        if (m.d) link.emit('data', m.d, m.f === 1);
      };
      link.on('close', () => { try { bc.close(); } catch (e) { /* 무시 */ } });
      bc.postMessage({ to: 'host', from: this.id, sys: 'hello' });
    });
  }
  stop() { /* 할 일 없음 */ }
}

/* ═══════════════════════════════ 4. 패드(게임 화면) 쪽 ═══════════════════════════════ */
const CODE_KEY = 'mg.room';
function makeCode() { return String(1000 + Math.floor(Math.random() * 9000)); }
export const PLAYER_COLORS = ['#ff4d5e', '#2f8bff', '#27c46b', '#ffb020'];

export class RemoteHost extends Emitter {
  constructor(opts = {}) {
    super();
    this.game = opts.game || 'game';
    this.maxPlayers = opts.maxPlayers || 4;
    this.local = opts.transport === 'local' || qsFlag('mglocal');
    this.state = 'idle';                 // idle | opening | open | failed
    this.signal = false;                 // 신호 서버에 붙어 있나(끊겨도 이미 이어진 폰은 그대로 간다)
    this.code = null;
    this.phones = new Map();
    this.turn = null; this.turnLabel = '';
    this.ui = null; this.uiFor = new Map();
    this._rev = 0; this._pingN = 0; this._panels = [];
    if (HAS_WIN) {
      window.addEventListener('pagehide', () => { this._broadcast({ k: 'nav' }); this._stopTransport(); });
      window.addEventListener('pageshow', e => { if (e.persisted && this.state !== 'opening') this.open(); });
    }
  }
  get url() { return this.code ? RemoteHost.controllerUrl(this.code) : ''; }
  static controllerUrl(code) { const u = new URL('controller.html', import.meta.url); if (qsFlag('mglocal')) u.search = '?mglocal'; u.hash = code; return u.href; }
  _setState(s) { if (this.state !== s) { this.state = s; this.emit('state', s); this._renderPanels(); } }
  _savedCode() { try { const v = JSON.parse(sessionStorage.getItem(CODE_KEY) || 'null'); return v && Date.now() - v.at < 6 * 3600e3 ? v.code : null; } catch (e) { return null; } }
  _saveCode(code) { try { sessionStorage.setItem(CODE_KEY, JSON.stringify({ code, at: Date.now() })); } catch (e) { /* 저장 못 해도 된다 */ } }

  /* 방 열기. 전에 쓰던 번호가 있으면 그대로(폰이 저절로 다시 붙게). 3번까지 해 보고 안 되면 state = 'failed' */
  open() {
    if (this._opening) return this._opening;
    this._setState('opening');
    this._opening = (async () => {
      let code = this._savedCode(), saved = !!code, lastErr = null;
      for (let i = 0; i < 3; i++) {
        if (!code) code = makeCode();
        try {
          await this._startTransport(code);
          this.code = code; this._saveCode(code); this._setState('open');
          return code;
        } catch (e) {
          lastErr = e; this._stopTransport();
          if (e.type === 'unavailable-id') { if (saved && i === 0) await wait(1000); else code = null; }   // 앞 화면이 번호를 아직 쥐고 있을 수 있어 한 번은 같은 번호로
          else await wait(700 * (i + 1));
        }
      }
      this.lastError = (lastErr && lastErr.type) || 'error';
      this._setState('failed');
      return null;
    })();
    this._opening.finally(() => { this._opening = null; });
    return this._opening;
  }
  async _startTransport(code) {
    const tr = this.local ? new LocalHostTransport(code) : new PeerHostTransport(code);
    this.transport = tr;
    tr.on('link', link => this._onLink(link));
    tr.on('signal', ok => { this.signal = ok; this.emit('signal', ok); this._renderPanels(); });
    tr.on('signal-failed', () => { this.emit('signal-failed'); this._renderPanels(); });
    await tr.start();
    this.signal = true;
    if (!this._beat) this._beat = setInterval(() => this._heartbeat(), 1000);
  }
  _stopTransport() { if (this.transport) { this.transport.stop(); this.transport = null; } this.signal = false; }
  close() { this._broadcast({ k: 'nav' }); this._stopTransport(); clearInterval(this._beat); this._beat = null; this.phones.clear(); this._setState('idle'); }

  _onLink(link) {
    const ph = { id: link.id, link, player: 0, hand: 'R', kid: false, hz: 0, cal: false, motion: true, rtt: null, bestRtt: 1e9, offAge: 0, offset: 0, lastSeen: now(), lost: false, ready: false };
    link.on('data', (m, fast) => this._onData(ph, m, fast));
    link.on('close', () => this._drop(ph));
  }
  _freeSlot() { for (let p = 1; p <= this.maxPlayers; p++) if (!this._phoneFor(p)) return p; return 0; }
  _phoneFor(p, except) { for (const ph of this.phones.values()) if (ph.player === p && !ph.lost && ph !== except) return ph; return null; }
  _drop(ph) { if (this.phones.get(ph.id) !== ph) return; this.phones.delete(ph.id); try { ph.link.close(); } catch (e) { /* 무시 */ } this._playersChanged(); }

  _onData(ph, m, fast) {
    if (!m || typeof m !== 'object') return;
    ph.lastSeen = now();
    if (ph.lost) { ph.lost = false; this._playersChanged(); }
    switch (m.k) {
      case 'hello': {
        if (this.phones.size >= 8 && !this.phones.has(ph.id)) { ph.link.send({ k: 'full' }); ph.link.close(); return; }
        const old = this.phones.get(ph.id); if (old && old !== ph) { try { old.link.close(); } catch (e) { /* 무시 */ } }
        this.phones.set(ph.id, ph);
        let want = m.player | 0;
        if (want < 1 || want > this.maxPlayers || this._phoneFor(want, ph)) want = this._freeSlot() || clamp(want, 1, this.maxPlayers) || 1;
        ph.player = want; ph.hand = m.hand === 'L' ? 'L' : 'R'; ph.kid = !!m.kid; ph.hz = m.hz | 0; ph.cal = !!m.cal; ph.motion = m.motion !== false; ph.ready = true;
        ph.link.send({ k: 'welcome', v: PROTOCOL, game: this.game, player: ph.player, max: this.maxPlayers });
        this._sendUI(ph); this._playersChanged();
        break;
      }
      case 'set': {                                    // 폰에서 번호 · 손 · 어린이 모드를 바꿈
        if (m.player) { const p = clamp(m.player | 0, 1, this.maxPlayers); const other = this._phoneFor(p, ph); if (other) other.player = ph.player; ph.player = p; }   // 이미 쓰는 번호면 서로 바꾼다
        if (m.hand) ph.hand = m.hand === 'L' ? 'L' : 'R';
        if (m.kid != null) ph.kid = !!m.kid;
        if (m.hz != null) ph.hz = m.hz | 0;
        if (m.cal != null) ph.cal = !!m.cal;
        if (m.motion != null) ph.motion = !!m.motion;
        this._playersChanged();
        break;
      }
      case 'po': {
        const rtt = now() - m.ht;
        ph.rtt = ph.rtt == null ? rtt : ph.rtt * 0.7 + rtt * 0.3;
        if (fast) ph.rttFast = ph.rttFast == null ? rtt : ph.rttFast * 0.7 + rtt * 0.3; else ph.rttRel = ph.rttRel == null ? rtt : ph.rttRel * 0.7 + rtt * 0.3;
        if (rtt <= ph.bestRtt + 1.5 || ++ph.offAge > 10) { ph.bestRtt = rtt; ph.offset = m.ht + rtt / 2 - m.pt; ph.offAge = 0; }   // 폰 시각 → 패드 시각
        this.emit('ping', { player: ph.player, rtt, fast: !!fast });
        break;
      }
      case 'ev': {
        if (!ph.ready) return;
        const player = this._gate(ph);
        if (!player) return;
        const e = Object.assign({}, m);
        const name = e.e; delete e.k; delete e.e;
        const tn = now();
        e.t = e.pt != null && ph.bestRtt < 1e8 ? clamp(e.pt + ph.offset, tn - 400, tn) : tn;   // 폰에서 일어난 때를 패드 시각으로(시계를 아직 못 맞췄으면 받은 때)
        e.player = player; e.phone = ph.id; e.hand = ph.hand; e.kid = ph.kid; e.src = 'phone';
        this.emit(name, e);
        this.emit('event', name, e);
        break;
      }
      case 'rw': {
        if (!ph.ready) return;
        const player = this._gate(ph);
        if (!player) return;
        m.player = player; m.phone = ph.id; m.src = 'phone'; delete m.k;
        this.emit('raw', m);
        break;
      }
      case 'bye': this._drop(ph); break;
    }
  }
  /* 차례가 정해져 있으면 그 번호 폰만 받는다. 그 번호 폰이 한 대도 없으면 아무 폰이나(한 대를 돌려 쓰기) */
  _gate(ph) {
    if (this.turn == null) return ph.player;
    if (ph.player === this.turn) return this.turn;
    return this._phoneFor(this.turn) ? 0 : this.turn;
  }
  _heartbeat() {
    const t = now();
    for (const ph of [...this.phones.values()]) {
      const idle = t - ph.lastSeen;
      if (idle > 15000) { this._drop(ph); continue; }
      if (idle > 4500 && !ph.lost) { ph.lost = true; this._playersChanged(); }
      const n = ++this._pingN, msg = { k: 'pi', n, ht: now(), rtt: ph.rtt == null ? null : Math.round(ph.rtt) };
      if (n % 4 === 0 || !ph.link.fast) ph.link.send(msg); else ph.link.sendFast(msg);     // 두 채널을 번갈아 잰다
    }
  }
  _broadcast(msg) { for (const ph of this.phones.values()) ph.link.send(msg); }
  _playersChanged() { this._sendTurn(); this.emit('players', this.players); this._renderPanels(); }

  /* 이어진 폰 목록(번호 순) */
  get players() {
    return [...this.phones.values()].filter(p => p.ready).sort((a, b) => a.player - b.player)
      .map(p => ({ id: p.id, player: p.player, hand: p.hand, kid: p.kid, hz: p.hz, cal: p.cal, motion: p.motion, lost: p.lost, rtt: p.rtt == null ? null : Math.round(p.rtt), rttFast: p.rttFast == null ? null : r1(p.rttFast), rttRel: p.rttRel == null ? null : r1(p.rttRel), fast: !!p.link.fast }));
  }
  get phoneCount() { let n = 0; for (const p of this.phones.values()) if (p.ready && !p.lost) n++; return n; }
  hasPhone(player) { return !!this._phoneFor(player); }

  /* 폰 화면 정하기. spec = { title, hint, buttons:[{id,label,sub,hold,color}], detect:[사건 이름], stream:bool, wait:'기다릴 때 글' }
     player 를 주면 그 번호 폰에만 다른 화면을 보낸다(null 로 지우기). */
  setUI(spec, player) {
    if (player) { if (spec) this.uiFor.set(player, spec); else this.uiFor.delete(player); }
    else { this.ui = spec; }
    for (const ph of this.phones.values()) if (ph.ready && (!player || ph.player === player)) this._sendUI(ph);
  }
  _sendUI(ph) {
    const spec = this.uiFor.get(ph.player) || this.ui;
    ph.link.send(Object.assign({ k: 'ui', rev: ++this._rev }, spec || { hint: '' }));
    this._sendTurnTo(ph);
  }
  /* 차례 알리기. player = 1~4, null 이면 «모두 같이» */
  setTurn(player, label) { this.turn = player == null ? null : player; this.turnLabel = label || (player ? player + 'P' : ''); this._sendTurn(); }
  _sendTurn() { for (const ph of this.phones.values()) if (ph.ready) this._sendTurnTo(ph); }
  _sendTurnTo(ph) {
    const share = this.turn != null && !this._phoneFor(this.turn);
    ph.link.send({ k: 'turn', p: this.turn, label: this.turnLabel, mine: this.turn == null || ph.player === this.turn || share, share });
  }
  /* 폰에 짧은 알림. target = 번호 | 'all'. opts = { kind:'good'|'bad'|'info', vib:[ms…], ms } */
  say(target, text, opts = {}) {
    const msg = Object.assign({ k: 'say', text }, opts);
    for (const ph of this.phones.values()) {
      if (!ph.ready) continue;
      if (target === 'all' || ph.player === target || (this.turn === target && !this._phoneFor(target))) ph.link.send(msg);
    }
  }

  /* ── 방 번호 · QR · 폰 목록 그리기 ── */
  mountLink(el, opts = {}) {
    if (!el) return;
    injectLinkStyle();
    const panel = { el, opts, qrFor: null };
    el.classList.add('mgl'); if (opts.compact) el.classList.add('mgl-compact');
    el.innerHTML = '<div class="mgl-qr" aria-hidden="true"></div><div class="mgl-info"><div class="mgl-t"></div><div class="mgl-code"></div><div class="mgl-state"></div><button type="button" class="mgl-retry" hidden>다시 잇기</button></div><div class="mgl-phones"></div>';
    el.querySelector('.mgl-retry').addEventListener('click', () => this.open());
    this._panels.push(panel);
    this._renderPanels();
    return panel;
  }
  _renderPanels() {
    for (const P of this._panels) {
      const el = P.el, q = s => el.querySelector(s);
      const st = this.state, code = this.code;
      q('.mgl-t').textContent = st === 'open' ? (P.opts.title || '폰 카메라로 찍어요') : st === 'failed' ? '방을 열지 못했어요' : '방을 여는 중…';
      q('.mgl-code').innerHTML = st === 'open' && code ? code.split('').map(d => '<b>' + d + '</b>').join('') : '<b>·</b><b>·</b><b>·</b><b>·</b>';
      q('.mgl-state').textContent = st === 'open' ? (this.signal ? (this.phoneCount ? '폰 ' + this.phoneCount + '대 이어짐' : '찍으면 번호가 저절로 들어가요') : '새 폰은 잠시 뒤에 이어 주세요') : st === 'failed' ? '인터넷을 확인하고 다시 눌러요' : '';
      q('.mgl-retry').hidden = st !== 'failed';
      if (st === 'open' && code && P.qrFor !== code) {
        P.qrFor = code;
        qrSvg(this.url).then(svg => { if (P.qrFor === code) q('.mgl-qr').innerHTML = svg; }).catch(() => { q('.mgl-qr').textContent = 'QR'; });
      }
      const list = this.players;
      q('.mgl-phones').innerHTML = list.length
        ? list.map(p => '<span class="mgl-ph' + (p.lost ? ' lost' : '') + '" style="--c:' + PLAYER_COLORS[(p.player - 1) % 4] + '"><i>' + p.player + 'P</i>' + (p.lost ? '끊김' : (p.rtt == null ? '이음' : p.rtt + 'ms')) + '</span>').join('')
        : '<span class="mgl-none">' + (P.opts.empty || '폰이 없어도 화면을 손가락으로 밀어 할 수 있어요') + '</span>';
    }
  }

  /* ── 폰이 없을 때: 손가락으로 밀기 → 폰과 같은 사건(press · aim · release · swing), src:'touch' ── */
  enableTouch(el, opts = {}) {
    const st = { id: null, pts: [], t0: 0 };
    const at = e => { const r = el.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, px: e.clientX, py: e.clientY, h: r.height, t: now() }; };
    const who = () => this.turn || 1;
    const down = e => {
      if (st.id != null || (opts.filter && !opts.filter(e))) return;
      st.id = e.pointerId; const p = at(e); st.pts = [p]; st.t0 = p.t;
      try { el.setPointerCapture(e.pointerId); } catch (x) { /* 없어도 됨 */ }
      this.emit('press', { id: 'touch', src: 'touch', player: who(), x: p.x * 2 - 1, y: p.y, t: p.t });
      e.preventDefault();
    };
    const move = e => {
      if (e.pointerId !== st.id) return;
      const p = at(e); st.pts.push(p); if (st.pts.length > 60) st.pts.shift();
      this.emit('aim', { src: 'touch', player: who(), x: p.x * 2 - 1, y: p.y, dx: p.x - st.pts[0].x, dy: p.y - st.pts[0].y, t: p.t });
    };
    const up = e => {
      if (e.pointerId !== st.id) return;
      st.id = null;
      const p = at(e); st.pts.push(p);
      const pts = st.pts, last = pts[pts.length - 1], first = pts[0];
      let k = pts.length - 1; while (k > 0 && last.t - pts[k].t < 90) k--;
      const a = pts[k], dtv = Math.max(16, last.t - a.t);
      const vx = (last.px - a.px) / dtv, vy = (last.py - a.py) / dtv;                 // px/ms
      const speed = Math.hypot(vx, vy) * 1000 / last.h;                               // 화면 높이의 몇 배 / 초
      const dist = Math.hypot(last.px - first.px, last.py - first.py) / last.h;
      const angEnd = Math.atan2(vx, -vy) * DEG;                                       // 0 = 위로, + = 오른쪽
      const mid = pts[Math.floor(pts.length * 0.4)];
      const angStart = Math.atan2(mid.px - first.px, -(mid.py - first.py)) * DEG;
      let curve = angEnd - angStart; if (curve > 180) curve -= 360; if (curve < -180) curve += 360;
      const weak = speed < 0.45 || dist < 0.05;
      const power = weak ? 0 : r2(Math.max(0.05, clamp01((speed - 0.45) / 2.6)));
      const twist = Math.abs(curve) < 6 || dist < 0.12 ? 0 : Math.round(clamp(-curve / 40, -1, 1) * 380);   // 끝에서 왼쪽으로 휘면 +
      const adx = Math.abs(last.px - first.px), ady = Math.abs(last.py - first.py);
      const dir = adx > ady ? (last.px > first.px ? 'right' : 'left') : (last.py < first.py ? 'up' : 'down');
      const base = { src: 'touch', player: who(), t: last.t };
      this.emit('release', Object.assign({ id: 'touch', held: Math.round(last.t - st.t0), power, weak, twist, angle: r1(angEnd), speed: r2(speed), x: last.x * 2 - 1, g: 0, a: 0 }, base));
      if (!weak) this.emit('swing', Object.assign({ power, dir, yaw: dir === 'left' ? 1 : dir === 'right' ? -1 : 0, angle: r1(angEnd), g: 0, a: 0 }, base));
    };
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    return () => { el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
  }
}

/* ═══════════════════════════════ 5. 폰 쪽 ═══════════════════════════════ */
export class RemotePhone extends Emitter {
  constructor(opts = {}) {
    super();
    this.local = opts.transport === 'local' || qsFlag('mglocal');
    this.transport = this.local ? new LocalPhoneTransport() : new PeerPhoneTransport();
    this.state = 'idle';                 // idle | connecting | open | retrying | failed
    this.code = null; this.link = null; this.rtt = null;
    this.profile = { player: 0, hand: 'R', kid: false, hz: 0, cal: false, motion: true };
    this.tries = 0; this._gen = 0; this._manual = false; this._lastHost = 0; this.lastError = '';
    if (HAS_WIN) {
      this._watch = setInterval(() => { if (this.state === 'open' && this.link && now() - this._lastHost > 4500) { const l = this.link; this.link = null; l.close(); } }, 1000);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && this.code && this.state === 'failed') this.retry(); });
      window.addEventListener('pagehide', () => { if (this.link) this.link.send({ k: 'bye' }); });
    }
  }
  _set(s) { if (this.state !== s) { this.state = s; this.emit('state', s); } }
  join(code) { this.code = String(code); this.tries = 0; this._manual = false; return this._attempt(); }
  retry() { if (!this.code) return; this.tries = 0; this._manual = false; return this._attempt(); }   // «다시 잇기» 단추
  leave() { this._manual = true; this._gen++; clearTimeout(this._timer); if (this.link) { this.link.send({ k: 'bye' }); this.link.close(); this.link = null; } this._set('idle'); }
  async _attempt() {
    const gen = ++this._gen;
    clearTimeout(this._timer);
    this._set(this.tries === 0 ? 'connecting' : 'retrying');
    try {
      const link = await this.transport.connect(this.code);
      if (gen !== this._gen) { link.close(); return; }
      this.link = link; this.tries = 0; this._lastHost = now(); this.lastError = '';
      link.on('data', (m, fast) => this._onData(m, fast));
      link.on('close', () => { if (gen === this._gen && !this._manual) { this.link = null; this._again(); } });
      link.send(Object.assign({ k: 'hello', v: PROTOCOL }, this.profile));
      this._set('open');
    } catch (e) {
      if (gen !== this._gen) return;
      this.lastError = (e && e.type) || 'error';
      this._again();
    }
  }
  /* 끊기면 3번까지 스스로 다시 잇는다. 그래도 안 되면 'failed' → 화면에 «다시 잇기» 단추 */
  _again() {
    if (this._manual) return;
    if (this.tries >= 3) { this._set('failed'); return; }
    this.tries++;
    this._set('retrying');
    this._timer = setTimeout(() => this._attempt(), [0, 1200, 2500, 4500][this.tries]);
  }
  _onData(m, fast) {
    if (!m || typeof m !== 'object') return;
    this._lastHost = now();
    switch (m.k) {
      case 'pi': {
        const reply = { k: 'po', n: m.n, ht: m.ht, pt: now() };
        if (fast) this.link.sendFast(reply); else this.link.send(reply);
        if (m.rtt != null) { this.rtt = m.rtt; this.emit('ping', m.rtt); }
        break;
      }
      case 'welcome': this.profile.player = m.player; this.game = m.game; this.maxPlayers = m.max || 4; this.emit('welcome', m); break;
      case 'ui': this.emit('ui', m); break;
      case 'turn': this.emit('turn', m); break;
      case 'say': this.emit('say', m); break;
      case 'nav': this.emit('nav'); break;
      case 'full': this._manual = true; this.emit('full'); break;
    }
  }
  setProfile(p) { Object.assign(this.profile, p); if (this.link) this.link.send(Object.assign({ k: 'set' }, p)); }
  sendEvent(name, data, pt) { if (this.link) this.link.send(Object.assign({ k: 'ev', e: name, pt: pt == null ? now() : pt }, data)); }
  sendRaw(data, pt) { if (this.link) this.link.sendFast(Object.assign({ k: 'rw', pt: pt == null ? now() : pt }, data)); }
}

/* ═══════════════════════════════ 6. QR · 방 번호 판 모양 ═══════════════════════════════ */
export async function qrSvg(text, opts = {}) {
  const qrcode = await loadScript(CDN.qr, 'qrcode');
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), m = opts.margin == null ? 3 : opts.margin, s = n + m * 2;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += 'M' + (c + m) + ' ' + (r + m) + 'h1v1h-1z';
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + s + ' ' + s + '" shape-rendering="crispEdges" role="img" aria-label="QR"><rect width="' + s + '" height="' + s + '" fill="' + (opts.light || '#fff') + '"/><path d="' + d + '" fill="' + (opts.dark || '#16233a') + '"/></svg>';
}

function injectLinkStyle() {
  if (!HAS_WIN || document.getElementById('mgl-style')) return;
  const s = document.createElement('style'); s.id = 'mgl-style';
  s.textContent = `
.mgl{display:grid;grid-template-columns:auto 1fr;gap:10px 16px;align-items:center;color:#16233a;text-align:left;word-break:keep-all}
.mgl-qr{width:var(--mgl-qr,148px);height:var(--mgl-qr,148px);background:#fff;border-radius:14px;padding:6px;box-shadow:0 4px 0 rgba(22,35,58,.16);display:flex;align-items:center;justify-content:center;font-weight:900;color:#9aa7b8}
.mgl-qr svg{width:100%;height:100%;display:block}
.mgl-info{min-width:0}
.mgl-t{font-weight:900;font-size:clamp(17px,1.5vw,22px);line-height:1.2}
.mgl-code{display:flex;gap:6px;margin:8px 0 6px}
.mgl-code b{width:clamp(34px,3.4vw,46px);height:clamp(44px,4.4vw,58px);border-radius:12px;background:#16233a;color:#ffe45c;font-size:clamp(26px,2.8vw,38px);font-weight:900;display:flex;align-items:center;justify-content:center;font-variant-numeric:tabular-nums;box-shadow:0 4px 0 rgba(0,0,0,.22)}
.mgl-state{font-weight:800;font-size:clamp(13px,1.1vw,16px);color:#4a5a70;min-height:1.3em;line-height:1.3}
.mgl-retry{margin-top:6px;border:0;border-radius:14px;background:#ffd23f;color:#16233a;font:inherit;font-weight:900;font-size:17px;padding:8px 18px;box-shadow:0 4px 0 rgba(22,35,58,.2)}
.mgl-phones{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:6px;min-height:34px;align-items:center}
.mgl-ph{display:inline-flex;align-items:center;gap:6px;background:#fff;border-radius:999px;padding:4px 12px 4px 4px;font-weight:900;font-size:15px;color:#16233a;box-shadow:0 3px 0 rgba(22,35,58,.14)}
.mgl-ph i{font-style:normal;background:var(--c);color:#fff;border-radius:999px;padding:3px 10px;font-size:15px}
.mgl-ph.lost{opacity:.55}
.mgl-none{font-weight:800;font-size:clamp(13px,1.1vw,16px);color:#4a5a70;line-height:1.3}
.mgl-compact{--mgl-qr:104px;gap:6px 12px}
.mgl-compact .mgl-code b{width:30px;height:40px;font-size:24px;border-radius:10px}
.mgl-compact .mgl-t{font-size:16px}
`;
  document.head.appendChild(s);
}
