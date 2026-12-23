/* shared/fx.js — 게임들이 같이 쓰는 효과 묶음(3D 와 무관한 것)
 *   Sound    : Web Audio 로 직접 만드는 소리(공 굴러가는 소리 · 핀 부딪힘 · 박수 · 함성 · 라켓 · 배경 음악)
 *   Confetti : 종이 꽃가루(2D 캔버스)
 *   bigText  : 화면 가운데 큰 글자 효과
 *   Governor : fps 가 30 아래로 3초 이어지면 품질을 한 단계 내림(3단계까지)
 *   그 밖     : 화면 켜 두기 · 전체 화면 · 작은 알림
 */
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const rand = (a, b) => a + Math.random() * (b - a);

/* ═══════════════════════════════ 소리 ═══════════════════════════════ */
export class Sound {
  constructor() { this.ctx = null; this.on = true; this.musicOn = true; this._roll = null; this._bgm = null; this._amb = null; this.rec = null; }
  /* 첫 터치 때 부른다(아이패드는 손이 닿아야 소리가 난다) */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
      try { this.ctx = new AC(); } catch (e) { return false; }
      const c = this.ctx;
      this.master = c.createGain(); this.master.gain.value = this.on ? 0.9 : 0;
      this.comp = c.createDynamicsCompressor(); this.comp.threshold.value = -14; this.comp.knee.value = 18; this.comp.ratio.value = 5; this.comp.attack.value = 0.004; this.comp.release.value = 0.2;
      this.master.connect(this.comp); this.comp.connect(c.destination);
      this.sfx = c.createGain(); this.sfx.gain.value = 1; this.sfx.connect(this.master);
      this.music = c.createGain(); this.music.gain.value = this.musicOn ? 0.5 : 0; this.music.connect(this.master);
      this._makeBuffers();
      try { const b = c.createBuffer(1, 1, 22050), s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(0); } catch (e) { /* 무시 */ }
    }
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    return true;
  }
  get ok() { return !!this.ctx && this.ctx.state === 'running'; }
  setOn(on) { this.on = on; if (this.master) this.master.gain.setTargetAtTime(on ? 0.9 : 0, this.ctx.currentTime, 0.03); }
  setMusic(on) { this.musicOn = on; if (this.music) this.music.gain.setTargetAtTime(on ? 0.5 : 0, this.ctx.currentTime, 0.1); }
  /* 녹화용: 나가는 소리를 따로 받아 둔다(시험 · 콘텐츠 녹화에서만 씀) */
  tap() { if (!this.ctx) return null; const d = this.ctx.createMediaStreamDestination(); this.comp.connect(d); return d.stream; }

  _makeBuffers() {
    const c = this.ctx, sr = c.sampleRate;
    // 흰 잡음 2초
    const nb = c.createBuffer(1, sr * 2, sr), nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    this.noiseBuf = nb;
    // 갈색 잡음(낮고 굵은) 2초 — 굴러가는 소리 · 웅성임
    const bb = c.createBuffer(1, sr * 2, sr), bd = bb.getChannelData(0); let last = 0;
    for (let i = 0; i < bd.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; bd[i] = last * 3.5; }
    this.brownBuf = bb;
    // 박수 3초: 손뼉 수백 번을 미리 섞어 둔다
    const len = sr * 3, ab = c.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = ab.getChannelData(ch);
      for (let k = 0; k < 520; k++) {
        const at = Math.floor(Math.random() * (len - sr * 0.05)), n = Math.floor(sr * rand(0.008, 0.022)), amp = rand(0.25, 0.9), tone = rand(0.25, 0.75);
        let lp = 0;
        for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; lp += (w - lp) * tone; d[at + i] += (w - lp * 0.6) * amp * Math.exp(-i / (n * 0.3)) * 0.35; }
      }
    }
    this.clapBuf = ab;
  }
  _src(buf, loop) { const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = !!loop; if (loop) s.loopStart = 0; return s; }

  tone(f, dur, o = {}) {
    if (!this.ok) return;
    const c = this.ctx, t = c.currentTime + (o.at || 0), os = c.createOscillator(), g = c.createGain();
    os.type = o.type || 'triangle'; os.frequency.setValueAtTime(f, t); if (o.to) os.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.vol || 0.15, t + (o.attack || 0.008)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    os.connect(g); g.connect(o.dest || this.sfx); os.start(t); os.stop(t + dur + 0.05);
  }
  noise(dur, o = {}) {
    if (!this.ok) return;
    const c = this.ctx, t = c.currentTime + (o.at || 0), s = this._src(o.brown ? this.brownBuf : this.noiseBuf), f = c.createBiquadFilter(), g = c.createGain();
    f.type = o.type || 'bandpass'; f.Q.value = o.q || 1.2;
    f.frequency.setValueAtTime(o.f0 || 800, t); if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.vol || 0.2, t + (o.attack || 0.01)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(o.dest || this.sfx); s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
  }

  /* ── 단추 · 알림 ── */
  tick() { this.tone(880, 0.06, { vol: 0.08 }); }
  pop() { this.tone(520, 0.12, { vol: 0.14, to: 1040 }); }
  good() { this.tone(784, 0.1, { vol: 0.13 }); this.tone(1046, 0.16, { vol: 0.13, at: 0.08 }); }
  bad() { this.tone(220, 0.22, { type: 'sawtooth', vol: 0.09, to: 150 }); }
  whoosh(p = 0.5) { this.noise(0.34, { vol: 0.12 + p * 0.22, f0: 500, f1: 1500 + p * 2600, q: 1.3 }); }
  jingle(name) {
    const N = { strike: [[523, 0], [659, 0.09], [784, 0.18], [1046, 0.27], [1318, 0.4], [1568, 0.52]], spare: [[523, 0], [659, 0.1], [784, 0.2], [1046, 0.32]], turn: [[660, 0], [880, 0.1]],
      win: [[523, 0], [523, 0.14], [523, 0.28], [659, 0.42], [784, 0.62], [659, 0.76], [784, 0.9], [1046, 1.08]], point: [[784, 0], [1175, 0.1]], lose: [[392, 0], [330, 0.16], [262, 0.34]], start: [[392, 0], [523, 0.12], [659, 0.24], [784, 0.36]] }[name] || [];
    N.forEach(([f, at], i) => { const last = i === N.length - 1; this.tone(f, last ? 0.55 : 0.16, { type: 'square', vol: 0.07, at }); this.tone(f * 2, last ? 0.5 : 0.14, { type: 'triangle', vol: 0.06, at }); });
  }

  /* ── 볼링 ── */
  rollStart() {
    if (!this.ok || this._roll) return;
    const c = this.ctx, s = this._src(this.brownBuf, true), lp = c.createBiquadFilter(), g = c.createGain(), lfo = c.createOscillator(), lg = c.createGain(), pan = c.createStereoPanner ? c.createStereoPanner() : null;
    const s2 = this._src(this.noiseBuf, true), bp = c.createBiquadFilter(), g2 = c.createGain();
    lp.type = 'lowpass'; lp.frequency.value = 220; lp.Q.value = 0.7; g.gain.value = 0.0001;
    lfo.frequency.value = 22; lg.gain.value = 0; lfo.connect(lg); lg.connect(g.gain);
    bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.8; g2.gain.value = 0.0001;
    s.connect(lp); lp.connect(g); s2.connect(bp); bp.connect(g2);
    const out = pan || g; if (pan) { g.connect(pan); g2.connect(pan); pan.connect(this.sfx); } else { g.connect(this.sfx); g2.connect(this.sfx); }
    s.start(); s2.start(); lfo.start();
    this._roll = { s, s2, lp, g, g2, lfo, lg, pan, bp };
  }
  /* speed 0~1, pan -1~1, far 0~1(멀어질수록 작게) */
  rollSet(speed, pan = 0, far = 0) {
    const r = this._roll; if (!r) return;
    const t = this.ctx.currentTime, v = clamp(speed, 0, 1), k = 1 - far * 0.55;
    r.g.gain.setTargetAtTime(0.5 * v * k, t, 0.05); r.lg.gain.setTargetAtTime(0.18 * v * k, t, 0.05);
    r.g2.gain.setTargetAtTime(0.035 * v * k, t, 0.05);
    r.lp.frequency.setTargetAtTime(150 + v * 330, t, 0.08); r.lfo.frequency.setTargetAtTime(14 + v * 22, t, 0.08);
    if (r.pan) r.pan.pan.setTargetAtTime(clamp(pan, -1, 1), t, 0.05);
  }
  rollStop() {
    const r = this._roll; if (!r) return; this._roll = null;
    const t = this.ctx.currentTime; r.g.gain.setTargetAtTime(0.0001, t, 0.06); r.g2.gain.setTargetAtTime(0.0001, t, 0.06);
    setTimeout(() => { try { r.s.stop(); r.s2.stop(); r.lfo.stop(); } catch (e) { /* 이미 멈춤 */ } }, 500);
  }
  /* 핀 n 개가 부딪히는 소리: 짧고 딱딱한 «딱» 여러 번 + 낮은 «쿵» */
  pinCrash(n = 5, power = 0.7) {
    if (!this.ok) return;
    const k = clamp(Math.round(n * 1.6) + 2, 3, 16);
    this.tone(95, 0.2, { type: 'sine', vol: 0.3 * power + 0.1, to: 48 });
    this.noise(0.16, { vol: 0.25 * power + 0.08, f0: 2400, f1: 700, q: 0.8 });
    for (let i = 0; i < k; i++) {
      const at = i === 0 ? 0 : Math.pow(Math.random(), 1.6) * (0.25 + n * 0.05), v = (0.26 * power + 0.06) * (1 - i / (k * 1.4));
      this.noise(rand(0.05, 0.11), { vol: v, f0: rand(1400, 3000), q: rand(2.5, 5), at, attack: 0.002 });
      this.tone(rand(380, 760), rand(0.04, 0.08), { type: 'sine', vol: v * 0.8, at, attack: 0.002, to: rand(240, 400) });
    }
  }
  pinTap(v = 0.3) { if (!this.ok) return; this.noise(0.06, { vol: 0.12 * v, f0: rand(1500, 2800), q: 4, attack: 0.002 }); this.tone(rand(420, 700), 0.05, { type: 'sine', vol: 0.1 * v, attack: 0.002 }); }
  gutter() { this.tone(140, 0.25, { type: 'sine', vol: 0.3, to: 60 }); this.noise(0.5, { vol: 0.12, f0: 500, f1: 180, q: 0.9, brown: true }); }
  thud(v = 0.4) { this.tone(110, 0.18, { type: 'sine', vol: 0.3 * v, to: 55 }); }
  sweep() { this.noise(0.9, { vol: 0.07, f0: 300, f1: 900, q: 0.7, attack: 0.2 }); this.tone(70, 0.9, { type: 'sawtooth', vol: 0.03, to: 90, attack: 0.2 }); }

  /* ── 관중 ── */
  clap(dur = 2.2, vol = 0.5) {
    if (!this.ok) return;
    const c = this.ctx, t = c.currentTime, s = this._src(this.clapBuf, true), g = c.createGain(), hp = c.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 600;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.25); g.gain.setValueAtTime(vol, t + dur * 0.55); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(hp); hp.connect(g); g.connect(this.sfx); s.start(t, Math.random() * 2); s.stop(t + dur + 0.1);
  }
  /* 와아! — 대역 잡음 두 줄(아 소리의 포먼트)에 올라가는 흐름 */
  cheer(power = 0.7, dur = 2.0) {
    if (!this.ok) return;
    const c = this.ctx, t = c.currentTime;
    [[720, 1.0], [1150, 0.7], [2500, 0.25]].forEach(([f, w]) => {
      const s = this._src(this.noiseBuf, true), bp = c.createBiquadFilter(), g = c.createGain();
      bp.type = 'bandpass'; bp.Q.value = 2.2; bp.frequency.setValueAtTime(f * 0.85, t); bp.frequency.linearRampToValueAtTime(f * 1.12, t + 0.35); bp.frequency.linearRampToValueAtTime(f, t + dur);
      const v = 0.3 * power * w;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.18); g.gain.setValueAtTime(v, t + dur * 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(bp); bp.connect(g); g.connect(this.sfx); s.start(t, Math.random()); s.stop(t + dur + 0.1);
    });
    this.clap(dur + 0.6, 0.38 * power + 0.1);
  }
  aww(power = 0.5) {
    if (!this.ok) return;
    const c = this.ctx, t = c.currentTime;
    [[620, 1.0], [980, 0.5]].forEach(([f, w]) => {
      const s = this._src(this.noiseBuf, true), bp = c.createBiquadFilter(), g = c.createGain();
      bp.type = 'bandpass'; bp.Q.value = 3; bp.frequency.setValueAtTime(f, t); bp.frequency.exponentialRampToValueAtTime(f * 0.6, t + 0.9);
      const v = 0.22 * power * w;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.12); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.0);
      s.connect(bp); bp.connect(g); g.connect(this.sfx); s.start(t, Math.random()); s.stop(t + 1.1);
    });
  }
  /* 잔잔한 웅성임 */
  ambience(on = true, vol = 0.05) {
    if (!this.ok) return;
    if (!on) { if (this._amb) { const a = this._amb; this._amb = null; a.g.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.3); setTimeout(() => { try { a.s.stop(); a.lfo.stop(); } catch (e) { /* 무시 */ } }, 1500); } return; }
    if (this._amb) return;
    const c = this.ctx, s = this._src(this.brownBuf, true), bp = c.createBiquadFilter(), g = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
    bp.type = 'bandpass'; bp.frequency.value = 520; bp.Q.value = 0.6; g.gain.value = vol; lfo.frequency.value = 0.23; lg.gain.value = vol * 0.5;
    lfo.connect(lg); lg.connect(g.gain); s.connect(bp); bp.connect(g); g.connect(this.sfx); s.start(); lfo.start();
    this._amb = { s, g, lfo };
  }

  /* ── 라켓 운동(테니스 · 배드민턴 · 탁구) ── */
  racket(power = 0.6) { this.tone(190 + power * 80, 0.09, { type: 'sine', vol: 0.3, to: 90, attack: 0.002 }); this.noise(0.07, { vol: 0.2 + power * 0.25, f0: 1800 + power * 1500, q: 1.2, attack: 0.002 }); this.tone(900 + power * 500, 0.05, { type: 'triangle', vol: 0.08, attack: 0.002 }); }
  bounce(v = 0.5) { this.tone(240, 0.07, { type: 'sine', vol: 0.16 * v + 0.05, to: 120, attack: 0.002 }); this.noise(0.04, { vol: 0.07 * v, f0: 900, q: 1, attack: 0.002 }); }
  net() { this.noise(0.22, { vol: 0.16, f0: 420, f1: 180, q: 0.8, brown: true }); }

  /* ── 배경 음악: 밝은 4마디 돌림(아주 작게). 켜고 끄기는 setMusic ── */
  bgm(on = true, bpm = 112) {
    if (!on) { if (this._bgm) { clearInterval(this._bgm.timer); this._bgm = null; } return; }
    if (!this.ok || this._bgm) return;
    const c = this.ctx, beat = 60 / bpm, st = { next: c.currentTime + 0.1, step: 0 };
    const CH = [[262, 330, 392], [196, 247, 294], [220, 262, 330], [175, 220, 262]], BASS = [131, 98, 110, 87], MEL = [784, 0, 659, 784, 880, 0, 784, 659, 587, 0, 659, 587, 523, 0, 587, 659];
    const note = (f, t, d, type, v) => { const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g); g.connect(this.music); o.start(t); o.stop(t + d + 0.03); };
    const sched = () => {
      while (st.next < c.currentTime + 0.25) {
        const s = st.step % 32, bar = Math.floor(s / 8) % 4, t = st.next;
        if (s % 8 === 0 || s % 8 === 4) note(BASS[bar], t, beat * 0.9, 'triangle', 0.16);
        if (s % 2 === 1) CH[bar].forEach(f => note(f, t, beat * 0.28, 'square', 0.022));
        const m = MEL[st.step % 16]; if (m && Math.floor(st.step / 32) % 2 === 1) note(m, t, beat * 0.42, 'triangle', 0.06);
        if (s % 4 === 2) { const n = this._src(this.noiseBuf), f = c.createBiquadFilter(), g = c.createGain(); f.type = 'highpass'; f.frequency.value = 6000; g.gain.setValueAtTime(0.03, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05); n.connect(f); f.connect(g); g.connect(this.music); n.start(t); n.stop(t + 0.06); }
        st.next += beat / 2; st.step++;
      }
    };
    this._bgm = { timer: setInterval(sched, 80) }; sched();
  }
}

/* ═══════════════════════════════ 종이 꽃가루 ═══════════════════════════════ */
export class Confetti {
  constructor(parent = document.body) {
    const cv = this.cv = document.createElement('canvas');
    cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:40';
    parent.appendChild(cv); this.g = cv.getContext('2d'); this.p = []; this.max = 260; this._fit(); this._on = false;
    window.addEventListener('resize', () => this._fit());
  }
  _fit() { const d = Math.min(window.devicePixelRatio || 1, 1.5); this.d = d; this.cv.width = Math.round(innerWidth * d); this.cv.height = Math.round(innerHeight * d); }
  /* kind: 'rain'(위에서 쏟아짐) · 'cannon'(아래 두 구석에서 쏘아 올림) · 'pop'(가운데에서 터짐) */
  burst(kind = 'cannon', n = 140, colors = ['#ff4d5e', '#ffd23f', '#27c46b', '#2f8bff', '#ff6fae', '#ffffff']) {
    const W = this.cv.width, H = this.cv.height, d = this.d;
    n = Math.min(n, this.max - this.p.length);
    for (let i = 0; i < n; i++) {
      let x, y, vx, vy;
      if (kind === 'rain') { x = rand(0, W); y = rand(-H * 0.3, -10); vx = rand(-60, 60) * d; vy = rand(120, 380) * d; }
      else if (kind === 'pop') { const a = rand(0, 6.283), s = rand(200, 900) * d; x = W / 2; y = H * 0.42; vx = Math.cos(a) * s; vy = Math.sin(a) * s - 250 * d; }
      else { const left = i % 2 === 0; x = left ? -10 : W + 10; y = H * rand(0.75, 1.0); const a = (left ? rand(-75, -35) : rand(-145, -105)) * Math.PI / 180, s = rand(700, 1500) * d; vx = Math.cos(a) * s; vy = Math.sin(a) * s; }
      this.p.push({ x, y, vx, vy, r: rand(0, 6.283), vr: rand(-9, 9), w: rand(7, 14) * d, h: rand(4, 9) * d, c: colors[(Math.random() * colors.length) | 0], t: 0, life: rand(2.2, 3.6), fl: rand(2, 6), ph: rand(0, 6.283), round: Math.random() < 0.2 });
    }
    if (!this._on) { this._on = true; this._last = performance.now(); requestAnimationFrame(t => this._tick(t)); }
  }
  clear() { this.p.length = 0; }
  _tick(now) {
    const dt = Math.min(0.05, (now - this._last) / 1000); this._last = now;
    const g = this.g, W = this.cv.width, H = this.cv.height, d = this.d;
    g.clearRect(0, 0, W, H);
    for (let i = this.p.length - 1; i >= 0; i--) {
      const p = this.p[i]; p.t += dt;
      if (p.t > p.life || p.y > H + 40) { this.p.splice(i, 1); continue; }
      p.vy += 900 * d * dt; p.vx *= 1 - 1.4 * dt; p.vy *= 1 - 0.9 * dt;
      p.x += (p.vx + Math.sin(p.t * p.fl + p.ph) * 70 * d) * dt; p.y += p.vy * dt; p.r += p.vr * dt;
      const a = clamp((p.life - p.t) / 0.5, 0, 1), sq = Math.abs(Math.cos(p.t * p.fl * 1.7 + p.ph));       // 팔랑팔랑 뒤집히는 느낌
      g.save(); g.globalAlpha = a; g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c;
      if (p.round) { g.beginPath(); g.ellipse(0, 0, p.w * 0.5, p.w * 0.5 * (0.25 + 0.75 * sq), 0, 0, 6.283); g.fill(); }
      else g.fillRect(-p.w / 2, -p.h / 2 * (0.2 + 0.8 * sq), p.w, p.h * (0.2 + 0.8 * sq));
      g.restore();
    }
    if (this.p.length) requestAnimationFrame(t => this._tick(t)); else { this._on = false; g.clearRect(0, 0, W, H); }
  }
}

/* ═══════════════════════════════ 큰 글자 효과 ═══════════════════════════════ */
let _fxStyle = false;
function fxStyle() {
  if (_fxStyle) return; _fxStyle = true;
  const s = document.createElement('style');
  s.textContent = `
.fx-layer{position:fixed;inset:0;pointer-events:none;z-index:45;display:flex;align-items:center;justify-content:center;overflow:hidden}
.fx-big{position:relative;display:flex;flex-direction:column;align-items:center;gap:.1em;font-family:"Black Han Sans","Jua",sans-serif;--a:#fff6a8;--b:#ffb800;--e1:#d98200;--e2:#8a4b00;--st:#5a2c00;animation:fxOut .35s ease-in forwards;animation-delay:var(--out,1.6s)}
.fx-big.blue{--a:#e4fbff;--b:#36b8ff;--e1:#1f7fd6;--e2:#0e3f8a;--st:#082a63}
.fx-big.green{--a:#f1ffd0;--b:#42d86e;--e1:#1f9a48;--e2:#0d5c2a;--st:#06401c}
.fx-big.red{--a:#fff0e0;--b:#ff5a4d;--e1:#c82a2a;--e2:#7a1010;--st:#4a0808}
.fx-big.gray{--a:#ffffff;--b:#b9c4d4;--e1:#7b879b;--e2:#465066;--st:#2b3344}
.fx-big.pink{--a:#fff0fa;--b:#ff6fbf;--e1:#d83a96;--e2:#8a1a5c;--st:#5a0e3b}
.fx-rays{position:absolute;left:50%;top:50%;width:160vmax;height:160vmax;margin:-80vmax 0 0 -80vmax;background:repeating-conic-gradient(from 0deg,rgba(255,255,255,.2) 0 7deg,transparent 7deg 15deg);border-radius:50%;-webkit-mask:radial-gradient(circle,#000 0,rgba(0,0,0,.5) 18%,transparent 42%);mask:radial-gradient(circle,#000 0,rgba(0,0,0,.5) 18%,transparent 42%);animation:fxSpin 9s linear infinite,fxFade .3s ease-out both}
.fx-word{position:relative;display:flex;font-size:var(--fs,min(19vw,24vh));line-height:1;letter-spacing:.02em;white-space:nowrap}
.fx-word span{position:relative;display:inline-block;color:transparent;animation:fxIn .55s cubic-bezier(.2,1.6,.4,1) both;animation-delay:calc(var(--i) * 45ms)}
.fx-word span::before{content:attr(data-c);position:absolute;left:0;top:0;color:var(--e1);-webkit-text-stroke:.14em var(--st);paint-order:stroke fill;text-shadow:0 .035em 0 var(--e1),0 .07em 0 var(--e2),0 .105em 0 var(--e2),0 .2em .22em rgba(0,0,0,.45);z-index:0}
.fx-word span::after{content:attr(data-c);position:absolute;left:0;top:0;background:linear-gradient(180deg,#fff 0%,var(--a) 30%,var(--b) 72%,var(--e1) 100%);-webkit-background-clip:text;background-clip:text;color:transparent;z-index:1}
.fx-sub{position:relative;font-family:"Jua","Black Han Sans",sans-serif;font-size:min(5.2vw,7vh);color:#fff;-webkit-text-stroke:.22em var(--st);paint-order:stroke fill;text-shadow:0 .1em .2em rgba(0,0,0,.4);animation:fxSub .4s .25s cubic-bezier(.2,1.5,.4,1) both;white-space:nowrap}
.fx-big.small .fx-word{--fs:min(11vw,15vh)}
.fx-big.mid .fx-word{--fs:min(14vw,19vh)}
@keyframes fxIn{0%{transform:translateY(.6em) scale(.2) rotate(-18deg);opacity:0}60%{opacity:1}100%{transform:none;opacity:1}}
@keyframes fxSub{0%{transform:scale(.3);opacity:0}100%{transform:none;opacity:1}}
@keyframes fxOut{to{transform:scale(1.35);opacity:0;filter:blur(6px)}}
@keyframes fxSpin{to{transform:rotate(360deg)}}
@keyframes fxFade{from{opacity:0}}
.fx-toast{position:fixed;left:50%;top:16%;transform:translateX(-50%);z-index:46;background:rgba(22,35,58,.92);color:#fff;font-family:"Jua",sans-serif;font-size:clamp(18px,2.2vw,28px);padding:.5em 1em;border-radius:1em;pointer-events:none;animation:fxToast .3s cubic-bezier(.2,1.5,.4,1) both;white-space:nowrap;box-shadow:0 5px 0 rgba(0,0,0,.2)}
@keyframes fxToast{0%{transform:translateX(-50%) scale(.3);opacity:0}100%{transform:translateX(-50%);opacity:1}}
`;
  document.head.appendChild(s);
}
let _layer = null;
function layer() { if (!_layer) { _layer = document.createElement('div'); _layer.className = 'fx-layer'; document.body.appendChild(_layer); } return _layer; }
/* 화면 가운데 큰 글자. opts = { style:'gold'|'blue'|'green'|'red'|'gray'|'pink', sub, ms, size:'small'|'mid', rays } */
export function bigText(text, opts = {}) {
  fxStyle();
  const L = layer(), el = document.createElement('div'), ms = opts.ms || 1700;
  el.className = 'fx-big ' + (opts.style || 'gold') + (opts.size ? ' ' + opts.size : '');
  el.style.setProperty('--out', (ms / 1000 - 0.35) + 's');
  if (opts.up) el.style.marginBottom = opts.up;         // 화면 가운데보다 위로 올리기(아래 그림을 가리지 않게)
  let h = opts.rays === false ? '' : '<div class="fx-rays"></div>';
  h += '<div class="fx-word">' + [...text].map((c, i) => c === ' ' ? '<span style="width:.3em"></span>' : '<span style="--i:' + i + '" data-c="' + c.replace(/"/g, '&quot;') + '">' + c + '</span>').join('') + '</div>';
  if (opts.sub) h += '<div class="fx-sub">' + opts.sub + '</div>';
  el.innerHTML = h;
  if (opts.replace !== false) L.querySelectorAll('.fx-big').forEach(n => n.remove());
  L.appendChild(el);
  setTimeout(() => el.remove(), ms + 50);
  return el;
}
export function clearBig() { if (_layer) _layer.textContent = ''; }
/* 3D 그림판(canvas)에 쓸 글자의 글꼴을 미리 받아 둔다. 한글 글꼴은 조각조각 나뉘어 있어서 쓸 글자를 알려 줘야 그 조각이 온다
   (안 그러면 전광판 · 현수막 글자가 기본 글꼴로 그려진다). 3초까지만 기다리고, 늦으면 기본 글꼴로 간다. */
export async function loadFonts(text = '') {
  const t = text + ' 0123456789PAD!?~…·:-★';
  try { await Promise.race([Promise.all([document.fonts.load('400 100px "Black Han Sans"', t), document.fonts.load('400 60px "Jua"', t)]), new Promise(r => setTimeout(r, 3000))]); } catch (e) { /* 글꼴이 늦으면 기본 글꼴로 */ }
}
let _toast = null, _toastT = 0;
export function toast(text, ms = 1800) {
  fxStyle();
  if (_toast) _toast.remove();
  _toast = document.createElement('div'); _toast.className = 'fx-toast'; _toast.textContent = text; document.body.appendChild(_toast);
  clearTimeout(_toastT); _toastT = setTimeout(() => { if (_toast) _toast.remove(); _toast = null; }, ms);
}

/* ═══════════════════════════════ 품질 조절 ═══════════════════════════════
 *  1초마다 fps 를 재서 30 아래(29.5 미만)가 3번 이어지면 한 단계 내린다. 3단계까지만.                          */
export class Governor {
  constructor(onChange, max = 3) {
    this.onChange = onChange; this.max = max; this.level = 0; this.low = 0; this.acc = 0; this.n = 0; this.fps = 60; this.hold = 2; this.history = []; this.skip = false;
    document.addEventListener('visibilitychange', () => { this.skip = true; });       // 화면이 가려졌다 돌아온 때는 세지 않는다
  }
  tick(dtMs) {
    if (this.skip) { this.skip = false; this.acc = 0; this.n = 0; return; }
    this.acc += Math.min(dtMs, 1500); this.n++;
    if (this.acc < 1000) return;
    this.fps = this.n * 1000 / this.acc; this.acc = 0; this.n = 0;
    this.history.push(Math.round(this.fps * 10) / 10); if (this.history.length > 60) this.history.shift();
    if (this.hold > 0) { this.hold--; return; }                     // 막 바꾼 직후 2초는 세지 않는다(셰이더 만드는 시간)
    if (this.fps < 29.5) this.low++; else this.low = 0;
    if (this.low >= 3 && this.level < this.max) { this.level++; this.low = 0; this.hold = 2; this.onChange(this.level, this.fps); }
  }
}

/* ═══════════════════════════════ 그 밖 ═══════════════════════════════ */
export async function keepAwake() {
  const get = async () => { try { if ('wakeLock' in navigator) return await navigator.wakeLock.request('screen'); } catch (e) { /* 못 잡아도 된다 */ } return null; };
  let lock = await get();
  document.addEventListener('visibilitychange', async () => { if (document.visibilityState === 'visible') lock = await get(); });
  return !!lock;
}
export function toggleFullscreen() {
  const d = document, e = d.documentElement;
  if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
  else { const f = e.requestFullscreen || e.webkitRequestFullscreen; if (f) { try { const p = f.call(e); if (p && p.catch) p.catch(() => {}); } catch (x) { /* 못 해도 된다 */ } } }
}
export const store = {
  get(k, d) { try { const v = localStorage.getItem('mg.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('mg.' + k, JSON.stringify(v)); } catch (e) { /* 저장 못 해도 된다 */ } },
};
