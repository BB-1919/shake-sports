/* tennis/sfx.js — 실제 녹음 소리(CC0 · freesound — README «그림 · 모형 · 소리» 표)
 *  shared/fx.js 의 Sound(Web Audio) 위에 얹는다. 소리 파일을 아직 못 받았거나 못 풀었으면 Sound 의 합성 소리로 대신한다.
 *  쓰는 법: const sfx = new Samples(sound);  sfx.hit(세기 0~1, x) · bounce(v, x) · net() · whoosh(p) · out() · cheer(p) · clap(vol) · crowd(on)
 *  x = 경기장 좌우 자리(m) — 소리를 좌우로 조금 나눈다.
 */
const BASE = new URL('../assets/sfx/', import.meta.url).href;
const NAMES = ['hit_soft', 'hit_mid', 'hit_hard', 'bounce', 'net', 'whoosh', 'out', 'cheer', 'applause', 'crowd_loop'];
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

export class Samples {
  constructor(sound) {
    this.s = sound; this.raw = {}; this.buf = {}; this.busy = {}; this.loop = null; this.failed = 0;
    for (const n of NAMES) fetch(BASE + n + '.mp3').then(r => (r.ok ? r.arrayBuffer() : null)).then(a => { if (a) { this.raw[n] = a; this._decode(); } else this.failed++; }).catch(() => { this.failed++; });
  }
  get loaded() { return Object.keys(this.buf).length; }
  _decode() {
    const c = this.s.ctx; if (!c) return;
    for (const n in this.raw) {
      if (this.buf[n] || this.busy[n]) continue;
      this.busy[n] = true; const a = this.raw[n]; delete this.raw[n];
      c.decodeAudioData(a).then(b => { this.buf[n] = b; if (n === 'crowd_loop' && this.loopWant) this.crowd(true, this.loopVol); }).catch(() => { this.failed++; });
    }
  }
  /* 한 번 울리기 → 울렸으면 true(소리 파일이 아직 없으면 false — 부른 쪽이 합성 소리로 대신한다) */
  play(n, o = {}) {
    const S = this.s; if (!S.ok) return false;
    this._decode();
    const b = this.buf[n]; if (!b) return false;
    const c = S.ctx, t = c.currentTime + (o.at || 0), src = c.createBufferSource(), g = c.createGain();
    src.buffer = b; src.playbackRate.value = o.rate || 1; g.gain.value = o.vol == null ? 0.8 : o.vol;
    let out = g;
    if (o.x != null && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = clamp(o.x / 9, -0.75, 0.75); g.connect(p); out = p; }
    src.connect(g); out.connect(S.sfx); src.start(t);
    return true;
  }
  /* 라켓: 세기에 따라 부드럽게 · 보통 · 세게 — 같은 소리가 되풀이돼 들리지 않게 높이를 조금씩 바꾼다 */
  hit(power = 0.6, x) {
    const n = power < 0.36 ? 'hit_soft' : power < 0.72 ? 'hit_mid' : 'hit_hard';
    if (!this.play(n, { vol: 0.55 + 0.45 * power, rate: 0.94 + Math.random() * 0.12, x })) this.s.racket(power);
  }
  bounce(v = 0.5, x) { if (!this.play('bounce', { vol: 0.18 + 0.6 * clamp(v, 0, 1), rate: 0.9 + Math.random() * 0.2, x })) this.s.bounce(v); }
  net(x) { if (!this.play('net', { vol: 0.85, x })) this.s.net(); }
  whoosh(p = 0.5, x) { if (!this.play('whoosh', { vol: 0.25 + 0.5 * p, rate: 0.85 + 0.35 * p, x })) this.s.whoosh(p); }
  out() { this.play('out', { vol: 0.95, at: 0.05 }); }
  cheer(power = 0.7, dur = 2) {
    const ok = this.play('cheer', { vol: 0.3 + 0.55 * power, rate: 0.96 + Math.random() * 0.08 });
    if (ok) { if (power > 0.5) this.play('applause', { vol: 0.45 * power, at: 0.25 }); }
    else this.s.cheer(power, dur);
  }
  clap(vol = 0.2, dur = 1.5) { if (!this.play('applause', { vol: clamp(vol * 2.4, 0.15, 0.8) })) this.s.clap(dur, vol); }
  aww(p = 0.5) { this.s.aww(p); }
  /* 관중석 웅성거림(되풀이) */
  crowd(on = true, vol = 0.22) {
    const S = this.s; this.loopWant = on; this.loopVol = vol;
    if (!on) { if (this.loop) { const L = this.loop; this.loop = null; L.g.gain.setTargetAtTime(0.0001, S.ctx.currentTime, 0.4); setTimeout(() => { try { L.src.stop(); } catch (e) { /* 무시 */ } }, 2000); } else S.ambience(false); return; }
    if (this.loop || !S.ok) return;
    this._decode();
    const b = this.buf.crowd_loop;
    if (!b) { S.ambience(true, 0.07); return; }
    S.ambience(false);
    const c = S.ctx, src = c.createBufferSource(), g = c.createGain();
    src.buffer = b; src.loop = true; g.gain.value = 0.0001; g.gain.setTargetAtTime(vol, c.currentTime, 0.6);
    src.connect(g); g.connect(S.sfx); src.start();
    this.loop = { src, g };
  }
  /* 관중 소리 크기를 잠깐 올렸다 내리기(긴 랠리 · 멋진 점수) */
  swell(k = 1) { if (!this.loop) return; const c = this.s.ctx, g = this.loop.g.gain; g.cancelScheduledValues(c.currentTime); g.setTargetAtTime(this.loopVol * (1 + k), c.currentTime, 0.15); g.setTargetAtTime(this.loopVol, c.currentTime + 1.2, 0.8); }
}
