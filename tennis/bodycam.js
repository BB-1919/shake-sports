/* tennis/bodycam.js — 4판: 큰 화면 기기(패드 · 맥 · TV 옆 노트북)의 카메라로 사람이 «서 있는 자리»를 읽는다. 폰은 그대로 라켓.
 *  - 몸 인식: MediaPipe tasks-vision PoseLandmarker(미니카와 같은 0.10.14 · lite 모델 · 한 번에 2명).
 *    메뉴에서 «카메라(몸으로)»를 고르고 시작할 때만 받는다(첫 화면 · 다른 방식에는 안 실림).
 *  - 좌우 = 어깨 · 엉덩이 가운데 x(거울 화면 기준 · 사람이 자기 오른쪽으로 가면 화면 선수도 오른쪽으로).
 *    앞뒤 = 몸 크기(어깨 폭 + 몸통 길이 — 가까이 오면 커짐 · 몸을 옆으로 틀어 어깨 폭만 줄어도 덜 흔들리게 둘을 섞음).
 *  - 처음에 «가운데 서서 2초» 가만히 있으면 그 자리 · 크기가 기준. 그 뒤로는 기준에서 벗어난 만큼을 돌려준다:
 *    u = 옆으로 어깨 폭 몇 개만큼(멀리 서도 같은 값이 되게 크기로 되돌림) · l = ln(지금 크기 ÷ 기준 크기)(+ = 카메라 쪽).
 *    작은 떨림은 버린다(u 0.12 · l 0.035 안) · 값은 부드럽게(지수 평균).
 *  - 둘이: 처음에 거울 화면 왼쪽 사람 = 1P · 오른쪽 = 2P. 그 뒤로는 옷 색 · 크기 · 자리로 «같은 사람»을 따라간다(폰 = 라켓과 몸이 같은 사람).
 *    둘이 자리를 바꾸면 «자리 바뀜»을 한 번 알리고 기준 자리를 서로 바꾼다(새로 선 자리 = 새 가운데 · 크기 기준은 저마다 그대로).
 *  - 2.5초 넘게 안 보이면 그 사람은 «기울여 이동»으로, 다시 1초 넘게 보이면 «몸으로»로 돌아간다(게임 쪽이 onEvent 로 알림).
 *  - ⛔ 카메라 영상은 이 기기 안에서만 쓴다: 어디에도 보내거나 저장하지 않는다. 어깨 · 엉덩이 자리 숫자와 옷 색 평균(짝 짓기용)만 쓴다.
 *  쓰는 법: const b = new BodyCam({ colors, onEvent }); await b.open(사람 수); 프레임마다 b.tick(now); b.slot(i) → { ok, u, l } · b.close() */
const MP_VER = '0.10.14';
const MP_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VER}/vision_bundle.mjs`;
const MP_WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VER}/wasm`;
const MP_MODELS = {
  lite: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  full: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
};
const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];
const CALIB_MS = 2000, LOST_MS = 2500, BACK_MS = 1000, NONE_MS = 4000, SWAP_N = 3;
const U_DEAD = 0.12, L_DEAD = 0.035;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('시간 초과')), ms))]);
const dead = (v, d) => Math.sign(v) * Math.max(0, Math.abs(v) - d);
const colDist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) * 4 + Math.abs(a[2] - b[2]);
const newSlot = () => ({ ok: false, cal: null, mx: null, size: null, col: null, u: 0, l: 0, seen: 0, since: 0, hist: [], calSince: 0, prog: 0, raw: null });

function camReason(e) {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return '카메라를 허락하지 않아서';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return '카메라가 없어서';
  if (n === 'NotReadableError') return '다른 앱이 카메라를 쓰고 있어서';
  return '카메라를 켜지 못해서';
}

const CSS = `#bcam{position:fixed;left:calc(.8em + env(safe-area-inset-left,0px));bottom:calc(1.1em + env(safe-area-inset-bottom,0px));z-index:21;width:clamp(150px,19vw,240px);pointer-events:none;font-size:clamp(11px,1.15vw,14px)}
#bcam .v{position:relative;aspect-ratio:4/3;border-radius:14px;overflow:hidden;background:#0d1440;box-shadow:0 .3em 0 rgba(0,0,0,.28),inset 0 0 0 2px rgba(255,255,255,.25)}
#bcam video,#bcam canvas{position:absolute;inset:0;width:100%;height:100%;object-fit:fill}
#bcam video{transform:scaleX(-1);opacity:.8}
#bcam .msg{position:absolute;left:5%;right:5%;bottom:9%;text-align:center;background:rgba(13,20,64,.84);color:#fff;border-radius:999px;padding:.25em .6em;font-size:1.1em;line-height:1.25;font-weight:400}
#bcam .msg:empty{display:none}
#bcam .bar{position:absolute;left:0;bottom:0;height:5px;background:#7dff8a;width:0;transition:width .12s}
#bcam small{display:block;margin-top:.35em;background:rgba(13,20,64,.72);color:#dfe6ff;border-radius:.8em;padding:.2em .6em;line-height:1.25}`;

export class BodyCam {
  constructor(o = {}) {
    this.colors = o.colors || ['#ff4d5e', '#2f8bff'];
    this.onEvent = o.onEvent || (() => {});
    this.model = o.model || 'lite';
    this.on = false; this.lm = null; this.loading = null; this.delegate = ''; this.forceCPU = false; this.fails = 0;
    this.every = 66; this.lastT = 0; this.lastVT = -1; this.runs = []; this.ar = 4 / 3;
    this.n = 1; this.slots = []; this.stats = { det: 0, swaps: 0, lost: 0, back: 0, none: 0, ready: 0 };
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    const box = this.box = document.createElement('div'); box.id = 'bcam'; box.hidden = true;
    box.innerHTML = '<div class="v"><video muted playsinline autoplay></video><canvas></canvas><b class="msg"></b><i class="bar"></i></div><small>📷 카메라 영상은 이 기기 안에서만 써요 · 어디에도 보내거나 저장하지 않아요</small>';
    document.body.appendChild(box);
    this.video = box.querySelector('video'); this.cv = box.querySelector('canvas'); this.ctx = this.cv.getContext('2d');
    this.msgEl = box.querySelector('.msg'); this.barEl = box.querySelector('.bar');
    this.samp = document.createElement('canvas'); this.samp.width = 48; this.samp.height = 36;
    this.sctx = this.samp.getContext('2d', { willReadFrequently: true });
  }
  static get supported() { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && window.isSecureContext !== false; }

  /* 켜기: 카메라 + 몸 인식. 안 되면 까닭(«…해서»)을 담은 Error 를 던진다 */
  async open(n) {
    this.n = clamp(n | 0, 1, 2); this.reset();
    if (!BodyCam.supported) throw new Error('이 기기에서는 카메라를 쓸 수 없어서');
    try { await this._openCam(); } catch (e) { console.warn('카메라', e); throw new Error(camReason(e)); }
    try { await withTimeout(this._load(), 40000); } catch (e) { console.warn('몸 인식', e); this.close(); throw new Error('몸 인식을 불러오지 못해서'); }
    this.on = true; this.box.hidden = false; this.t0 = performance.now();
    this._say(this.n === 2 ? '두 사람 다 카메라 앞 제자리에 서요' : '카메라 앞 가운데에 서요');
  }
  close() {
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    this.stream = null; try { this.video.srcObject = null; } catch (_) { /* 무시 */ }
    this.on = false; this.box.hidden = true;
  }
  reset() {
    this.slots = Array.from({ length: this.n }, newSlot);
    this.order = 1; this.flipN = 0; this.oneSince = 0; this.lastAny = 0; this.noneSaid = false; this.sayUntil = 0;
    this._say(''); this._bar(0);
  }
  slot(i) { return this.slots[i] || null; }
  get ready() { return this.on && this.slots.length > 0 && this.slots.every(s => s.cal); }

  async _openCam() {
    const v = this.video;
    if (this.stream && this.stream.getVideoTracks().some(t => t.readyState === 'live')) { await v.play().catch(() => {}); return; }
    const st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
    this.stream = st; v.srcObject = st; v.muted = true;
    await v.play().catch(() => {});
    const t0 = performance.now(); while (!v.videoWidth && performance.now() - t0 < 6000) await sleep(60);
    if (!v.videoWidth) { this.close(); throw Object.assign(new Error('카메라 그림이 안 와요'), { name: 'NoFrames' }); }
    this.ar = v.videoWidth / v.videoHeight; this.cv.width = v.videoWidth; this.cv.height = v.videoHeight;
    this.box.querySelector('.v').style.aspectRatio = String(this.ar);
  }
  _load() {
    if (this.lm) return Promise.resolve(this.lm);
    if (this.loading) return this.loading;
    const pr = this.loading = (async () => {
      const vision = await import(MP_URL);
      const files = await vision.FilesetResolver.forVisionTasks(MP_WASM);
      const make = delegate => vision.PoseLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: MP_MODELS[this.model] || MP_MODELS.lite, delegate }, runningMode: 'VIDEO', numPoses: 2,
        minPoseDetectionConfidence: 0.5, minPosePresenceConfidence: 0.5, minTrackingConfidence: 0.5,
      });
      let lm = null;
      if (!this.forceCPU) { try { lm = await make('GPU'); this.delegate = 'GPU'; } catch (e) { console.warn('몸 인식: 그래픽칩이 안 돼서 보통 방식으로', e); } }
      if (!lm) { lm = await make('CPU'); this.delegate = 'CPU'; }
      this.lm = lm; return lm;
    })();
    pr.catch(() => { if (this.loading === pr) this.loading = null; });
    return pr;
  }

  /* 프레임마다 부른다 — 인식은 66ms(느린 기기 100ms)에 한 번 이하 · 새 카메라 그림이 왔을 때만 */
  tick(now) {
    if (!this.on) return;
    const v = this.video;
    if (!this.lm || v.readyState < 2 || !v.videoWidth || now - this.lastT < this.every || v.currentTime === this.lastVT) { this._status(now); return; }
    this.lastT = now; this.lastVT = v.currentTime;
    let r; const t0 = performance.now();
    try { r = this.lm.detectForVideo(v, now); this.fails = 0; this.detMs = (this.detMs || 0) * 0.9 + (performance.now() - t0) * 0.1; }
    catch (e) {
      console.warn('몸 인식 오류', e); this.fails++;
      if (this.delegate === 'GPU' && !this.forceCPU) { this.forceCPU = true; const old = this.lm; this.lm = null; this.loading = null; try { old.close(); } catch (_) { /* 무시 */ } this._load().catch(() => this._fail()); }
      else if (this.fails >= 3) this._fail();
      return;
    }
    this.runs.push(now); while (this.runs.length && now - this.runs[0] > 1000) this.runs.shift();
    this.stats.det++;
    const people = ((r && r.landmarks) || []).map(lm => this._person(lm)).filter(Boolean);
    const t1 = performance.now();
    if (people.length) { this.lastAny = now; this._sample(people); }
    this._update(people, now);
    this._draw(people);
    this.restMs = (this.restMs || 0) * 0.9 + (performance.now() - t1) * 0.1;
    this._status(now);
  }
  _fail() { this.close(); this.onEvent('fail', -1); }

  // 랜드마크 한 사람 → 자리 · 크기(크기는 프레임 높이 단위로 — 가로 · 세로 비율을 맞춰 잼)
  _person(lm) {
    const ok = (i, th = 0.5) => { const p = lm[i]; return p && p.x > -0.02 && p.x < 1.02 && p.y > -0.02 && p.y < 1.0 && (p.visibility === undefined || p.visibility > th); };
    if (!ok(11) || !ok(12)) return null;
    const ls = lm[11], rs = lm[12], hips = ok(23, 0.4) && ok(24, 0.4);
    const sx = (ls.x + rs.x) / 2, sy = (ls.y + rs.y) / 2;
    const hx = hips ? (lm[23].x + lm[24].x) / 2 : sx, hy = hips ? (lm[23].y + lm[24].y) / 2 : sy + 0.25;
    const shW = Math.hypot((ls.x - rs.x) * this.ar, ls.y - rs.y), torso = Math.max(0.02, Math.hypot((hx - sx) * this.ar, hy - sy));
    if (shW < 0.02) return null;
    return { lm, mx: 1 - (hips ? (sx + hx) / 2 : sx), shW, torso, size: shW + 0.5 * torso, sx, sy, hx, hy, col: null, score: 0 };
  }
  // 옷 색 평균(몸통 가운데 9점 · 48×36 작은 그림에서) — 둘이 자리를 바꿔도 같은 사람을 따라가는 데만 쓴다
  _sample(people) {
    const W = 48, H = 36;
    let d; try { this.sctx.drawImage(this.video, 0, 0, W, H); d = this.sctx.getImageData(0, 0, W, H).data; } catch (_) { return; }
    for (const q of people) {
      let r = 0, g = 0, b = 0, n = 0;
      for (const a of [0.2, 0.45, 0.7]) for (const k of [-0.25, 0, 0.25]) {
        const x = q.sx + (q.hx - q.sx) * a + k * (q.lm[11].x - q.lm[12].x), y = q.sy + (q.hy - q.sy) * a;
        const px = Math.round(x * (W - 1)), py = Math.round(y * (H - 1));
        if (px < 0 || py < 0 || px >= W || py >= H) continue;
        const o = (py * W + px) * 4; r += d[o]; g += d[o + 1]; b += d[o + 2]; n++;
      }
      if (n) { const s = r + g + b + 1; q.col = [r / s, g / s, s / (765 * n)]; }
    }
  }
  _cost(s, q) {
    if (s.mx == null) return 1;
    let c = Math.abs(s.mx - q.mx) * 2.5 + Math.abs(Math.log(q.size / s.size)) * 1.5;
    if (s.col && q.col) c += colDist(s.col, q.col) * 2;
    return c;
  }
  // 사람 ↔ 자리(1P · 2P) 짝 짓기
  _match(cand, now) {
    const S = this.slots, n = this.n, out = new Array(n).fill(null);
    if (!cand.length) return out;
    const has = S.map(s => s.mx != null);
    if (!has.some(Boolean)) {                         // 처음: 거울 화면 왼쪽 = 1P · 오른쪽 = 2P
      if (n === 1 || cand.length >= 2) { cand.slice(0, n).sort((a, b) => a.mx - b.mx).forEach((q, i) => { out[i] = q; }); this.oneSince = 0; }
      else { if (!this.oneSince) this.oneSince = now; if (now - this.oneSince > 3000) out[0] = cand[0]; }      // 둘이 하는데 한 사람만 3초 넘게 → 그 사람이 1P
      return out;
    }
    if (n === 1) { let best = null, bc = 1e9; for (const q of cand) { const c = this._cost(S[0], q) - q.score * 0.5; if (c < bc) { bc = c; best = q; } } out[0] = best; return out; }
    if (has[0] !== has[1]) {                          // 한 자리만 사람이 있음: 닮은 사람은 그 자리, 남은 사람은 빈자리
      const i = has[0] ? 0 : 1, j = 1 - i;
      if (cand.length === 1) out[i] = cand[0];
      else { const a = this._cost(S[i], cand[0]) <= this._cost(S[i], cand[1]); out[i] = a ? cand[0] : cand[1]; out[j] = a ? cand[1] : cand[0]; }
      return out;
    }
    if (cand.length >= 2) {
      const a = this._cost(S[0], cand[0]) + this._cost(S[1], cand[1]), b = this._cost(S[0], cand[1]) + this._cost(S[1], cand[0]);
      if (a <= b) { out[0] = cand[0]; out[1] = cand[1]; } else { out[0] = cand[1]; out[1] = cand[0]; }
    } else { const q = cand[0]; out[this._cost(S[0], q) <= this._cost(S[1], q) ? 0 : 1] = q; }
    return out;
  }
  _update(people, now) {
    for (const q of people) q.score = q.size * (1.25 - Math.abs(q.mx - 0.5));
    const cand = people.sort((a, b) => b.score - a.score).slice(0, 2);      // 크고 가운데 가까운 두 사람까지(뒤 배경에서 잘못 잡힌 것 빼기)
    const pairs = this._match(cand, now), S = this.slots;
    for (let i = 0; i < S.length; i++) {
      const s = S[i], q = pairs[i];
      if (q) { if (!s.seen || now - s.seen > 400) s.since = now; s.seen = now; this._feed(s, q, now, i); }
      else if (!s.cal && s.hist.length && now - s.seen > 300) { s.hist = []; s.prog = 0; }
      if (!s.cal) continue;
      if (s.ok && now - s.seen > LOST_MS) { s.ok = false; this.stats.lost++; this.onEvent('lost', i); }
      else if (!s.ok && now - s.seen < 300 && now - s.since >= BACK_MS) { s.ok = true; this.stats.back++; this.onEvent('back', i); }
    }
    // 둘이 자리를 바꿨나: 1P · 2P 의 좌우 순서가 3번 이어 뒤집히면
    if (S.length === 2 && S[0].cal && S[1].cal && pairs[0] && pairs[1]) {
      const ord = Math.sign(S[1].mx - S[0].mx);
      if (ord && ord !== this.order) { if (++this.flipN >= SWAP_N) { this.order = ord; this.flipN = 0; const t = S[0].cal.mx; S[0].cal.mx = S[1].cal.mx; S[1].cal.mx = t; this.stats.swaps++; this.onEvent('swap', -1); } }
      else this.flipN = 0;
    }
    if (!S.some(s => s.cal) && !this.noneSaid && now - Math.max(this.lastAny, this.t0 || 0) > NONE_MS) { this.noneSaid = true; this.stats.none++; this.onEvent('none', -1); }
  }
  _feed(s, q, now, i) {
    s.mx = s.mx == null ? q.mx : s.mx + (q.mx - s.mx) * 0.5;
    s.size = s.size == null ? q.size : s.size + (q.size - s.size) * 0.35;
    if (q.col) s.col = s.col ? s.col.map((v, k) => v + (q.col[k] - v) * 0.1) : q.col.slice();
    s.raw = q;
    if (!s.cal) {                                     // 기준 맞추기: 2초 동안 자리 5% · 크기 12% 안에서 가만히
      if (!s.hist.length) s.calSince = now;
      s.hist.push([q.mx, q.size]);
      const xs = s.hist.map(h => h[0]), ss = s.hist.map(h => h[1]);
      if (Math.max(...xs) - Math.min(...xs) > 0.05 || Math.max(...ss) / Math.min(...ss) > 1.12) { s.hist = [[q.mx, q.size]]; s.calSince = now; }
      s.prog = clamp((now - s.calSince) / CALIB_MS, 0, 1);
      if (s.prog >= 1) {
        const m = k => s.hist.reduce((a, h) => a + h[k], 0) / s.hist.length;
        s.cal = { mx: m(0), size: m(1), shW: q.shW }; s.mx = s.cal.mx; s.size = s.cal.size; s.hist = []; s.ok = true; s.since = now; s.u = s.l = 0;
        this.stats.ready++; this.onEvent('ready', i); this.sayUntil = now + 1600; this._say(this.slots.every(x => x.cal) ? '준비 끝! 몸으로 움직여요' : '');
        if (this.slots.length === 2 && this.slots[0].cal && this.slots[1].cal) this.order = Math.sign(this.slots[1].mx - this.slots[0].mx) || 1;
      }
      return;
    }
    const C = s.cal, k = C.size / s.size;
    s.u = dead((s.mx - C.mx) * this.ar * k / C.shW, U_DEAD);          // 옆으로 어깨 폭 몇 개(기준 거리로 되돌림) · + = 거울 화면 오른쪽
    s.l = dead(Math.log(s.size / C.size), L_DEAD);                    // + = 카메라 쪽(앞)
  }
  _draw(people) {
    const c = this.ctx, W = this.cv.width, H = this.cv.height;
    c.clearRect(0, 0, W, H);
    const lw = Math.max(2, W / 110);
    const line = (q, col, w) => {
      const L = q.lm, P = i => [(1 - L[i].x) * W, L[i].y * H];               // 거울 화면에 맞춰 좌우를 뒤집어 그림
      c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'round'; c.beginPath();
      for (const [a, b] of BONES) { if (!L[a] || !L[b] || (L[a].visibility ?? 1) < 0.3 || (L[b].visibility ?? 1) < 0.3) continue; const pa = P(a), pb = P(b); c.moveTo(pa[0], pa[1]); c.lineTo(pb[0], pb[1]); }
      c.stroke();
      if (L[0]) { const h = P(0); c.fillStyle = col; c.beginPath(); c.arc(h[0], h[1], w * 2.2, 0, Math.PI * 2); c.fill(); }
    };
    const mine = new Set();
    this.slots.forEach((s, i) => {
      if (!s.raw || !people.includes(s.raw)) return;
      mine.add(s.raw); line(s.raw, this.colors[i] || '#fff', lw * 1.4);
      if (this.n > 1 || !s.cal) {
        const L = s.raw.lm, x = (1 - L[0].x) * W, y = Math.max(H * 0.08, L[0].y * H - H * 0.07);
        c.font = `${Math.round(H / 11)}px "Black Han Sans", sans-serif`; c.textAlign = 'center'; c.lineWidth = lw; c.strokeStyle = 'rgba(13,20,64,.9)';
        const t = this.n > 1 ? (i + 1) + 'P' : ''; if (t) { c.strokeText(t, x, y); c.fillStyle = '#fff'; c.fillText(t, x, y); }
      }
    });
    for (const q of people) if (!mine.has(q)) line(q, 'rgba(255,255,255,.45)', lw);
  }
  _status(now) {
    if (now < this.sayUntil) return;
    const S = this.slots, who = i => (this.n > 1 ? (i + 1) + 'P ' : '');
    let t = '', p = 0;
    if (!S.every(s => s.cal)) {
      const seen = S.filter(s => s.mx != null && now - s.seen < 400).length;
      t = seen < this.n ? (this.n === 2 ? (seen ? '두 사람 모두 보이게 서요' : '두 사람 다 카메라 앞에 서요') : '카메라 앞 가운데에 서요') : (this.n === 2 ? '두 사람 다 제자리에서 2초 가만히' : '가운데 서서 2초 가만히');
      p = S.reduce((a, s) => a + (s.cal ? 1 : s.prog), 0) / S.length;
    } else { const i = S.findIndex(s => !s.ok); if (i >= 0) t = who(i) + '몸이 안 보여요'; }
    this._say(t); this._bar(p);
  }
  _say(t) { if (this.msgEl.textContent !== t) this.msgEl.textContent = t; }
  _bar(p) { this.barEl.style.width = (p * 100).toFixed(0) + '%'; }
  /* 시험 · 화면 확인용 */
  debug() {
    const now = performance.now();
    return { on: this.on, model: this.model, delegate: this.delegate, n: this.n, ready: this.ready, fps: this.runs.length, every: this.every, stats: Object.assign({}, this.stats),
      detMs: +(this.detMs || 0).toFixed(1), restMs: +(this.restMs || 0).toFixed(1),
      vt: +(this.video.currentTime || 0).toFixed(2), vw: this.video.videoWidth || 0,
      slots: this.slots.map(s => ({ ok: s.ok, cal: !!s.cal, u: +s.u.toFixed(2), l: +s.l.toFixed(3), mx: s.mx == null ? null : +s.mx.toFixed(3), col: s.col ? s.col.map(v => +v.toFixed(3)) : null, seenAgo: s.seen ? Math.round(now - s.seen) : null, prog: +s.prog.toFixed(2) })),
      msg: this.msgEl.textContent };
  }
}
