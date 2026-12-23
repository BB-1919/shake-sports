/* shared/people.js — 운동선수 캐릭터(직접 만든 3D · 받아 온 모형 없음).
 * 둥근 머리 · 통통한 몸의 장난감 같은 선수. 달리기 · 준비 자세 · 휘두르기(앞 · 뒤 · 내려치기) · 공 띄우기 · 기뻐하기 · 아쉬워하기를
 * 관절 각도를 시간에 따라 계산해서 움직인다(미리 만든 동작 파일 없음).
 *
 * 선수는 자기 좌표에서 +z 를 보고 선다. 오른손은 -x 쪽. 왼손잡이는 통째로 좌우를 뒤집는다.
 */
import { THREE, canvasTex, mergeGeos, placed } from './stage.js';

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const ease = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const SKIN = [0xffd9b8, 0xf6c7a0, 0xe8b488], HAIR = [0x2b2118, 0x4a3220, 0x1c1c22, 0x6b4a2a];

let _strings = null;
function stringsTex() {
  if (!_strings) _strings = canvasTex(64, 64, (g, w) => { g.clearRect(0, 0, w, w); g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 1.2; for (let i = 4; i < w; i += 7) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, w); g.moveTo(0, i); g.lineTo(w, i); g.stroke(); } });
  return _strings;
}
let _blob = null;
export function blobTex() {
  if (!_blob) _blob = canvasTex(64, 64, (g, w) => { const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); r.addColorStop(0, 'rgba(0,0,0,.5)'); r.addColorStop(0.55, 'rgba(0,0,0,.22)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, w, w); });
  return _blob;
}
/* 라켓: 손잡이 + 타원 테 + 줄. 손에서 위(+y)로 뻗는다. head = 라켓 머리 가운데(꼬리 · 맞는 자리 계산용) */
export function makeRacket(color = 0xff3b4e) {
  const g = new THREE.Group();
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.2, 8), new THREE.MeshLambertMaterial({ color: 0x22252e })); grip.position.y = 0.1; g.add(grip);
  const throat = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.12, 6), new THREE.MeshLambertMaterial({ color })); throat.position.y = 0.26; g.add(throat);
  const frame = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.014, 6, 22), new THREE.MeshLambertMaterial({ color })); frame.scale.set(1, 1.28, 1); frame.position.y = 0.49; g.add(frame);
  const str = new THREE.Mesh(new THREE.CircleGeometry(0.128, 18), new THREE.MeshBasicMaterial({ map: stringsTex(), transparent: true, side: THREE.DoubleSide, depthWrite: false })); str.scale.set(1, 1.28, 1); str.position.y = 0.49; g.add(str);
  const head = new THREE.Object3D(); head.position.y = 0.5; g.add(head);
  g.userData.head = head;
  return g;
}

export class Athlete {
  /* o = { color(윗옷), shorts, skin, hair, cap(모자 색 · 없으면 머리카락만), scale, hand:'R'|'L', racket:색|false } */
  constructor(o = {}) {
    const s = this.s = o.scale || 1;
    this.hand = o.hand === 'L' ? 'L' : 'R';
    const skin = o.skin == null ? SKIN[(Math.random() * SKIN.length) | 0] : o.skin, hair = o.hair == null ? HAIR[(Math.random() * HAIR.length) | 0] : o.hair;
    const M = c => new THREE.MeshLambertMaterial({ color: c });
    const mShirt = M(o.color == null ? 0xff3b4e : o.color), mShort = M(o.shorts == null ? 0xffffff : o.shorts), mSkin = M(skin), mHair = M(hair), mShoe = M(0xffffff), mDark = M(0x1a1d26);
    const root = this.group = new THREE.Group();
    const body = this.body = new THREE.Group(); root.add(body);                    // 좌우 뒤집기 · 크기는 여기에
    body.scale.set(this.hand === 'L' ? -s : s, s, s);
    const hips = this.hips = new THREE.Group(); hips.position.y = 0.6; body.add(hips);
    hips.add(new THREE.Mesh(placed(new THREE.CapsuleGeometry(0.17, 0.08, 3, 10), 0, 0.02, 0, 0, 0, Math.PI / 2), mShort));
    const torso = this.torso = new THREE.Group(); torso.position.y = 0.1; hips.add(torso);
    torso.add(new THREE.Mesh(placed(new THREE.CapsuleGeometry(0.2, 0.2, 4, 12), 0, 0.22, 0), mShirt));
    const head = this.head = new THREE.Group(); head.position.y = 0.62; torso.add(head);
    head.add(new THREE.Mesh(new THREE.SphereGeometry(0.21, 18, 14), mSkin));
    head.add(new THREE.Mesh(placed(new THREE.SphereGeometry(0.218, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.52), 0, 0.012, -0.012, -0.22), mHair));
    if (o.cap != null) {
      head.add(new THREE.Mesh(placed(new THREE.SphereGeometry(0.224, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.42), 0, 0.02, 0), M(o.cap)));
      head.add(new THREE.Mesh(placed(new THREE.CylinderGeometry(0.15, 0.15, 0.02, 14, 1, false, -Math.PI / 2, Math.PI), 0, 0.075, 0.13, 0.12), M(o.cap)));
    }
    for (const x of [-0.075, 0.075]) head.add(new THREE.Mesh(placed(new THREE.SphereGeometry(0.026, 8, 6), x, 0.0, 0.195), mDark));
    head.add(new THREE.Mesh(placed(new THREE.TorusGeometry(0.05, 0.011, 5, 10, Math.PI), 0, -0.075, 0.185, 0, 0, Math.PI), mDark));       // 웃는 입
    // 팔: 어깨 → 위팔 → 팔꿈치 → 아래팔 → 손
    const arm = (side) => {
      const sh = new THREE.Group(); sh.position.set(side * 0.25, 0.4, 0); torso.add(sh);
      sh.add(new THREE.Mesh(placed(new THREE.CapsuleGeometry(0.058, 0.2, 3, 8), 0, -0.14, 0), mShirt));
      const el = new THREE.Group(); el.position.y = -0.28; sh.add(el);
      el.add(new THREE.Mesh(placed(new THREE.CapsuleGeometry(0.05, 0.2, 3, 8), 0, -0.13, 0), mSkin));
      const hand = new THREE.Group(); hand.position.y = -0.29; el.add(hand);
      hand.add(new THREE.Mesh(new THREE.SphereGeometry(0.062, 8, 6), mSkin));
      return { sh, el, hand };
    };
    this.aR = arm(-1); this.aL = arm(1);
    const leg = (side) => {
      const hp = new THREE.Group(); hp.position.set(side * 0.1, -0.02, 0); hips.add(hp);
      hp.add(new THREE.Mesh(placed(new THREE.CapsuleGeometry(0.075, 0.18, 3, 8), 0, -0.15, 0), mSkin));
      const kn = new THREE.Group(); kn.position.y = -0.29; hp.add(kn);
      kn.add(new THREE.Mesh(placed(new THREE.CapsuleGeometry(0.062, 0.17, 3, 8), 0, -0.14, 0), mSkin));
      kn.add(new THREE.Mesh(placed(new THREE.CapsuleGeometry(0.066, 0.12, 3, 8), 0, -0.275, 0.05, Math.PI / 2), mShoe));
      return { hp, kn };
    };
    this.lR = leg(-1); this.lL = leg(1);
    if (o.racket !== false) {
      this.racket = makeRacket(o.racket == null ? 0xffe14a : o.racket);
      this.racket.rotation.x = Math.PI;            // 손에서 팔 방향(아래)으로 뻗게 → 팔을 들면 라켓이 그 방향으로
      this.aR.hand.add(this.racket);
      this.racketHead = this.racket.userData.head;
    }
    // 발밑 그림자
    const sg = new THREE.PlaneGeometry(1, 1); sg.rotateX(-Math.PI / 2);
    this.shadow = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ map: blobTex(), transparent: true, depthWrite: false })); this.shadow.position.y = 0.012; this.shadow.scale.setScalar(0.95 * s); this.shadow.renderOrder = -1;
    root.add(this.shadow);
    // 상태
    this.t = Math.random() * 10; this.run = 0; this.phase = 0; this.face = 0; this.act = null; this.ready = 0; this.readySide = 1; this.mood = 0; this.moodT = 0;
    this.J = { ty: 0, tx: 0.12, hy: 0, hx: 0, rx: -0.5, rz: -0.25, ry: 0, re: 0.9, lx: -0.4, lz: 0.2, le: 0.9, lRx: 0, lRk: 0.3, lLx: 0, lLk: 0.3, bob: 0, rw: 0 };
    this._w = new THREE.Vector3();
  }
  /* 휘두르기. kind = 'fore'(오른쪽→왼쪽) · 'back'(왼쪽→오른쪽) · 'smash'(위에서 내려치기) · 'lob'(아래에서 위로) */
  swing(kind = 'fore', dur = 0.34) { this.act = { kind, t: 0, dur }; }
  /* 공 띄우기(서브 준비): 왼팔을 위로 */
  toss(dur = 0.9) { this.act = { kind: 'toss', t: 0, dur }; }
  cheer(dur = 1.6) { this.mood = 1; this.moodT = dur; }
  sad(dur = 1.4) { this.mood = -1; this.moodT = dur; }
  /* 라켓 뒤로 빼기(공이 다가올 때): amount 0~1, side = +1(포핸드 쪽) / -1(백핸드 쪽) */
  setReady(amount, side = 1) { this.ready = amount; this.readySide = side; }
  get swinging() { return !!(this.act && this.act.kind !== 'toss'); }
  /* 지금 휘두르는 중에 라켓이 공에 닿는 때인가(0~1, 0.42 쯤이 맞는 순간) */
  racketWorld(out) { return this.racketHead ? this.racketHead.getWorldPosition(out) : this.group.getWorldPosition(out).setY(1); }

  /* speed = 달리는 빠르기(m/s), face = 바라보는 방향(라디안 · +z 기준 y축 회전), lean = 달리는 쪽으로 기울기(-1~1) */
  update(dt, speed = 0, face = 0, lean = 0) {
    this.t += dt;
    const J = this.J, k = 1 - Math.exp(-dt * 14), run = clamp(speed / 5.5, 0, 1);
    this.run = lerp(this.run, run, 1 - Math.exp(-dt * 8));
    this.phase += dt * (5.5 + 7 * this.run);
    const sn = Math.sin(this.phase), cs = Math.cos(this.phase), r = this.run, idle = 1 - r, breathe = Math.sin(this.t * 2.2);
    // 바탕 자세: 준비 자세 ↔ 달리기
    const T = {
      ty: 0, tx: 0.16 + 0.18 * r, hy: 0, hx: -0.05,
      rx: lerp(-0.65, -0.35 + 0.55 * sn, r), rz: -0.22, ry: 0, re: lerp(1.15, 1.25, r), rw: 0,
      lx: lerp(-0.55, -0.35 - 0.55 * sn, r), lz: 0.22, le: lerp(1.1, 1.25, r),
      lRx: lerp(-0.28, -0.25 + 0.95 * sn, r), lRk: lerp(0.55, 0.45 + 0.85 * Math.max(0, cs), r),
      lLx: lerp(-0.28, -0.25 - 0.95 * sn, r), lLk: lerp(0.55, 0.45 + 0.85 * Math.max(0, -cs), r),
      bob: idle * 0.025 * (0.5 + 0.5 * Math.sin(this.t * 6.5)) + r * 0.05 * Math.abs(sn) + 0.006 * breathe,
    };
    // 라켓 뒤로 빼기
    if (this.ready > 0.01 && !this.act) {
      const a = this.ready, sd = this.readySide;
      T.ty = lerp(T.ty, sd > 0 ? -0.95 : 1.0, a); T.rz = lerp(T.rz, sd > 0 ? -1.25 : 0.35, a); T.rx = lerp(T.rx, sd > 0 ? -0.25 : -1.0, a); T.re = lerp(T.re, sd > 0 ? 0.45 : 1.2, a);
      T.lx = lerp(T.lx, -0.9, a); T.lz = lerp(T.lz, sd > 0 ? 0.5 : 0.2, a); T.tx = lerp(T.tx, 0.22, a);
    }
    // 동작
    let snap = k;
    const A = this.act;
    if (A) {
      A.t += dt; const p = clamp(A.t / A.dur, 0, 1);
      if (A.kind === 'fore' || A.kind === 'back') {
        const sd = A.kind === 'fore' ? 1 : -1, sw = ease(p * 1.25);            // 몸통을 돌리며 팔을 옆으로 뻗어 휘두른다
        T.ty = sd > 0 ? lerp(-1.05, 1.15, sw) : lerp(1.1, -0.95, sw);
        T.rz = sd > 0 ? lerp(-1.35, -1.05, sw) : lerp(0.45, -1.35, sw);
        T.rx = sd > 0 ? lerp(-0.2, -0.95, sw) : lerp(-1.1, -0.55, sw);
        T.re = lerp(0.5, 0.15, Math.sin(p * Math.PI)); T.rw = sd * lerp(-0.5, 0.6, sw);
        T.lx = -0.7; T.lz = sd > 0 ? lerp(0.7, 0.15, sw) : 0.3; T.tx = 0.25; T.lRk = 0.7; T.lLk = 0.7;
        snap = 1 - Math.exp(-dt * 34);
      } else if (A.kind === 'smash') {
        const sw = ease(p * 1.3);
        T.rx = lerp(-3.05, -0.75, sw); T.rz = lerp(-0.25, 0.1, sw); T.re = lerp(0.9, 0.1, Math.sin(Math.min(1, p * 1.4) * Math.PI * 0.5)); T.tx = lerp(-0.25, 0.5, sw); T.ty = lerp(-0.4, 0.35, sw);
        T.lx = lerp(-2.2, -0.3, sw); T.bob = 0.1 * Math.sin(p * Math.PI);
        snap = 1 - Math.exp(-dt * 34);
      } else if (A.kind === 'lob') {
        const sw = ease(p * 1.2);
        T.rx = lerp(0.5, -2.4, sw); T.rz = -0.5; T.re = 0.3; T.tx = lerp(0.35, -0.1, sw); T.lRk = lerp(0.9, 0.3, sw); T.lLk = lerp(0.9, 0.3, sw);
        snap = 1 - Math.exp(-dt * 30);
      } else if (A.kind === 'toss') {
        const up = ease(p * 2.2);
        T.lx = lerp(-0.6, -2.95, up); T.lz = 0.1; T.le = lerp(1.0, 0.05, up); T.rx = lerp(-0.5, -2.6, ease(p * 1.6)); T.rz = -0.35; T.re = lerp(1.0, 1.5, up); T.tx = lerp(0.12, -0.22, up); T.hx = lerp(0, -0.45, up); T.ty = -0.35 * up;
        T.lRk = 0.75; T.lLk = 0.75;
      }
      if (p >= 1) this.act = null;
    }
    // 기뻐하기 · 아쉬워하기
    if (this.moodT > 0) {
      this.moodT -= dt;
      if (this.mood > 0) { const j = Math.abs(Math.sin(this.t * 9)); T.rx = -2.8; T.lx = -2.8; T.rz = -0.45; T.lz = 0.45; T.re = 0.2; T.le = 0.2; T.bob = 0.16 * j; T.tx = -0.05; T.lRk = 0.3 + 0.5 * (1 - j); T.lLk = 0.3 + 0.5 * (1 - j); T.hx = -0.25; }
      else { T.tx = 0.5; T.hx = 0.45; T.rx = -0.1; T.lx = -0.1; T.re = 0.2; T.le = 0.2; T.bob = 0; }
    }
    for (const key in T) J[key] += (T[key] - J[key]) * (key === 'bob' ? k : snap);
    // 관절에 넣기
    const g = this.group;
    let d = face - this.face; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
    this.face += d * (1 - Math.exp(-dt * 10));
    g.rotation.y = this.face;
    this.hips.position.y = 0.6 + J.bob - 0.05 * (J.lRk + J.lLk - 0.6) * 0.5;
    this.hips.rotation.y = J.ty * 0.35; this.hips.rotation.z = -lean * 0.12 * this.run;
    this.torso.rotation.set(J.tx, J.ty * 0.65, 0);
    this.head.rotation.set(J.hx, -J.ty * 0.55, 0);
    this.aR.sh.rotation.set(J.rx, J.ry, J.rz); this.aR.el.rotation.x = -J.re; this.aR.hand.rotation.set(0, J.rw, 0);
    this.aL.sh.rotation.set(J.lx, 0, J.lz); this.aL.el.rotation.x = -J.le;
    this.lR.hp.rotation.x = J.lRx; this.lR.kn.rotation.x = J.lRk;
    this.lL.hp.rotation.x = J.lLx; this.lL.kn.rotation.x = J.lLk;
    this.shadow.scale.setScalar((0.95 - J.bob * 1.5) * this.s);
  }
}
