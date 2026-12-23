/* bowling/lane.js — 볼링 물리(공 · 핀 · 레인)와 점수 규칙.
 * 물리 엔진(cannon-es)은 밖에서 받아 쓴다 — 브라우저는 CDN 것, 시험은 node 것을 넣는다. 그림 · 소리와는 무관한 순수 계산.
 *
 * 좌표(m): x = 오른쪽, y = 위, z = 뒤(공은 -z 쪽으로 굴러간다). 파울 라인 z = 0, 맨 앞 핀 z = -L.
 */
export const DIM = {
  L: 13.5,            // 파울 라인에서 맨 앞 핀까지(진짜는 18.3m — 아이가 기다리지 않게 줄였다)
  half: 0.5334,       // 레인 반 너비
  gutter: 0.235,      // 거터 너비
  pitch: 1.9,         // 옆 레인과의 간격
  deckBack: 0.93,     // 맨 앞 핀에서 레인 끝까지
  pinH: 0.381, pinCom: 0.146, pinMass: 1.35,
  ballR: 0.1085, ballMass: 7.2,
  spot: 0.3048,       // 핀 사이 간격
  minSpeed: 4.4, maxSpeed: 9.6,
};
/* 핀 자리(맨 앞 핀 기준 [x, z]). 번호는 볼링 핀 번호 − 1: 0 = 맨 앞, 1·2 = 둘째 줄 왼·오, … 6~9 = 맨 뒷줄 */
export const SPOTS = (() => { const a = []; for (let r = 0; r < 4; r++) for (let i = 0; i <= r; i++) a.push([(i - r / 2) * DIM.spot, -r * DIM.spot * Math.sqrt(3) / 2]); return a; })();
/* 핀 모양: 세로로 쌓은 공 다섯 개 [바닥에서 높이, 반지름] + 바닥에 닿는 납작한 원판 */
export const PIN_SPH = [[0.052, 0.05], [0.112, 0.0605], [0.172, 0.05], [0.25, 0.027], [0.335, 0.0325]];
/* 핀 겉모양(돌려서 만드는 곡선) [반지름, 높이] */
export const PIN_PROFILE = [[0, 0], [0.026, 0], [0.0285, 0.004], [0.036, 0.02], [0.048, 0.05], [0.056, 0.08], [0.0605, 0.114], [0.057, 0.148], [0.047, 0.185], [0.034, 0.218], [0.0245, 0.25], [0.0235, 0.268], [0.027, 0.292], [0.0315, 0.318], [0.0325, 0.338], [0.029, 0.36], [0.019, 0.375], [0, 0.381]];

const G_FLOOR = 1, G_PIT = 2, G_BALL = 4, G_PINS = 8, G_BASE = 16, G_WALL = 32, G_PB = 64;   // G_PB = 공과 부딪히는 핀 부분(배 · 머리)
const H = 1 / 240;                                   // 물리 한 걸음
const PIN_FAT = 1.06;                                // 핀끼리 부딪히는 몸통을 조금 통통하게(아이도 스트라이크가 나오게 핀이 더 잘 번진다)
const DAMP0 = [0.1, 0.16];                           // 핀의 평소 감쇠(곧은 움직임 · 회전)
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export function createLane(C, o = {}) {
  const L = DIM.L;
  const world = new C.World({ gravity: new C.Vec3(0, -9.82, 0) });
  world.allowSleep = true;
  world.solver.iterations = 12;
  const mLane = new C.Material('lane'), mBall = new C.Material('ball'), mPin = new C.Material('pin'), mWall = new C.Material('wall');
  const cm = (a, b, friction, restitution) => world.addContactMaterial(new C.ContactMaterial(a, b, { friction, restitution, contactEquationStiffness: 1e8, contactEquationRelaxation: 3 }));
  cm(mBall, mLane, 0.06, 0.05); cm(mBall, mPin, 0.1, 0.66); cm(mPin, mPin, 0.16, 0.62); cm(mPin, mLane, 0.13, 0.34); cm(mPin, mWall, 0.2, 0.45); cm(mBall, mWall, 0.2, 0.15);

  const plane = (y, group) => { const b = new C.Body({ type: C.Body.STATIC, material: mLane }), s = new C.Plane(); s.collisionFilterGroup = group; s.collisionFilterMask = G_BALL | G_PINS | G_BASE; b.addShape(s); b.quaternion.setFromEuler(-Math.PI / 2, 0, 0); b.position.set(0, y, 0); world.addBody(b); return b; };
  plane(0, G_FLOOR);                                   // 레인
  plane(-0.25, G_PIT);                                 // 레인 밖(뒤쪽 구덩이 · 옆 거터) — 레인을 벗어난 핀 · 공만 여기에 닿는다
  const wall = (x, y, z, hx, hy, hz) => { const b = new C.Body({ type: C.Body.STATIC, material: mWall }), s = new C.Box(new C.Vec3(hx, hy, hz)); s.collisionFilterGroup = G_WALL; s.collisionFilterMask = G_BALL | G_PINS; b.addShape(s); b.position.set(x, y, z); world.addBody(b); return b; };
  const sideX = DIM.half + DIM.gutter + 0.04;
  wall(-sideX, 0.3, -L - 0.55, 0.04, 0.6, 1.1); wall(sideX, 0.3, -L - 0.55, 0.04, 0.6, 1.1);   // 양옆 벽(핀이 튕겨 돌아온다)
  wall(0, 0.35, -L - 1.62, 1.1, 0.7, 0.05);                                                      // 뒤 쿠션

  const lane = {
    world, C, L, time: 0, pins: [], state: 'none', bumper: false, hookAx: 0, firstHitAt: null, gutterSide: 0,
    onHit: null,          // (종류 'ball'|'pin'|'wall'|'bumper', 세기 m/s, 자리 {x,y,z})
    onGutter: null,
  };

  /* ── 핀 ── */
  for (let i = 0; i < 10; i++) {
    const b = new C.Body({ mass: DIM.pinMass, material: mPin, allowSleep: true, sleepSpeedLimit: 0.12, sleepTimeLimit: 0.35, linearDamping: DAMP0[0], angularDamping: DAMP0[1] });
    PIN_SPH.forEach(([y, r], k) => {
      // 공과는 배(가장 굵은 곳) · 머리만 부딪힌다 — 공 가운데 높이에서 반듯하게 맞아야 핀이 공 밑에 깔리지 않고 시원하게 날아간다
      const s = new C.Sphere(r * (k < 3 ? PIN_FAT : 1)); s.collisionFilterGroup = k === 1 || k === 4 ? G_PINS | G_PB : G_PINS; s.collisionFilterMask = G_FLOOR | G_BALL | G_PINS | G_WALL; b.addShape(s, new C.Vec3(0, y - DIM.pinCom, 0));
    });
    const base = new C.Cylinder(0.03, 0.03, 0.03, 10); base.collisionFilterGroup = G_BASE; base.collisionFilterMask = G_FLOOR; b.addShape(base, new C.Vec3(0, 0.015 - DIM.pinCom, 0));
    b.idx = i; b.active = false; b.off = false;
    b.addEventListener('collide', e => {
      if (!lane.onHit) return;
      const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
      if (v < 0.5) return;
      const other = e.body;
      if (other === lane.ball) return;                 // 공–핀은 공 쪽에서 알린다
      if (other.idx != null && other.idx < b.idx) return;   // 핀–핀은 한 번만
      lane.onHit(other.idx != null ? 'pin' : (other.material === mWall ? 'wall' : 'floor'), v, b.position);
    });
    lane.pins.push(b);
  }
  /* 핀 세우기. mask = 세울 핀(비트 0~9 · 기본 전부) */
  lane.rack = (mask = 1023) => {
    for (const b of lane.pins) {
      if (b.active) { world.removeBody(b); b.active = false; }
      if (!(mask >> b.idx & 1)) continue;
      b.position.set(SPOTS[b.idx][0], DIM.pinCom, -L + SPOTS[b.idx][1]); b.quaternion.set(0, 0, 0, 1);
      b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0); b.force.set(0, 0, 0); b.torque.set(0, 0, 0);
      b.previousPosition.copy(b.position); b.interpolatedPosition.copy(b.position); b.previousQuaternion.copy(b.quaternion); b.interpolatedQuaternion.copy(b.quaternion);
      setPinFloor(b, false);
      world.addBody(b); b.active = true; b.allowSleep = true; b.sleep();
    }
    lane.firstHitAt = null; lane.armed = false;
  };
  /* 공이 다가오면 핀을 모두 깨워 둔다 — 자고 있는 핀은 첫 걸음에 «벽»처럼 굳어 있어서, 공과 다른 핀이 튕겨 나가 버린다 */
  lane.arm = () => { lane.armed = true; for (const b of lane.pins) if (b.active) { b.allowSleep = false; b.wakeUp(); } };
  function setPinFloor(b, off) {
    b.off = off;
    const fl = off ? G_PIT : G_FLOOR;
    for (const s of b.shapes) s.collisionFilterMask = s.collisionFilterGroup === G_BASE ? fl : (fl | G_BALL | G_PINS | G_WALL);
  }
  const upY = b => 1 - 2 * (b.quaternion.x * b.quaternion.x + b.quaternion.z * b.quaternion.z);
  /* 쓰러진 핀인가: 20° 넘게 기울었거나 · 주저앉았거나 · 레인 밖으로 나갔거나 */
  lane.isDown = b => !b.active || b.off || upY(b) < 0.94 || b.position.y < DIM.pinCom - 0.04;
  lane.standingMask = () => { let m = 0; for (const b of lane.pins) if (!lane.isDown(b)) m |= 1 << b.idx; return m; };
  lane.pinsMoving = () => { for (const b of lane.pins) { if (!b.active || b.sleepState === C.Body.SLEEPING) continue; if (b.velocity.lengthSquared() > 0.006 || b.angularVelocity.lengthSquared() > 0.12) return true; } return false; };
  /* 다 멈춘 뒤: 서 있는 핀을 다시 재운다(다음 공까지 흔들리지 않게) */
  lane.rest = () => { for (const b of lane.pins) if (b.active) { b.allowSleep = true; b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0); b.sleep(); } lane.armed = false; };

  /* ── 공 ── */
  const ball = lane.ball = new C.Body({ mass: DIM.ballMass, material: mBall, allowSleep: false, linearDamping: 0.015, angularDamping: 0.02 });
  const bs = new C.Sphere(DIM.ballR); bs.collisionFilterGroup = G_BALL; bs.collisionFilterMask = G_FLOOR | G_PB | G_WALL; ball.addShape(bs);
  ball.addEventListener('collide', e => {
    const other = e.body;
    if (other.idx == null) return;
    if (lane.firstHitAt == null) lane.firstHitAt = lane.time;
    if (lane.onHit) { const v = Math.abs(e.contact.getImpactVelocityAlongNormal()); if (v > 0.3) lane.onHit('ball', v, other.position); }
  });
  let ballIn = false;
  /* 공 던지기. x = 서는 자리(-0.45~0.45), speed(m/s), hook = 휨(-1~1 · + 는 왼쪽으로), angle = 처음 방향(라디안 · + 는 오른쪽) */
  lane.launch = ({ x = 0, speed = 7, hook = 0, angle = 0 }) => {
    if (!ballIn) { world.addBody(ball); ballIn = true; }
    speed = clamp(speed, 2, 12);
    bs.collisionFilterMask = G_FLOOR | G_PB | G_WALL;
    ball.type = C.Body.DYNAMIC; ball.mass = DIM.ballMass; ball.updateMassProperties(); ball.linearDamping = 0.015; ball.angularDamping = 0.02;
    ball.position.set(clamp(x, -0.47, 0.47), DIM.ballR + 0.002, -0.3); ball.quaternion.set(0, 0, 0, 1);
    ball.velocity.set(Math.sin(angle) * speed, 0, -Math.cos(angle) * speed);
    ball.angularVelocity.set(-speed / DIM.ballR, -hook * 10, 0);
    ball.previousPosition.copy(ball.position); ball.interpolatedPosition.copy(ball.position); ball.previousQuaternion.copy(ball.quaternion); ball.interpolatedQuaternion.copy(ball.quaternion);
    lane.hookAx = -clamp(hook, -1, 1) * 0.62;        // 옆으로 미는 가속(m/s²) — 느린 공일수록 오래 받아 더 휜다
    lane.state = 'lane'; lane.gutterSide = 0; lane.firstHitAt = null; lane.launchAt = lane.time; lane.pitAt = null; lane.ballOff = false;
  };
  lane.removeBall = () => { if (ballIn) { world.removeBody(ball); ballIn = false; } lane.state = 'none'; };

  world.addEventListener('preStep', () => {
    if (lane.state === 'lane') {
      const p = ball.position, v = ball.velocity;
      if (p.z > -L + 0.3) v.x += lane.hookAx * smooth(0.25, 0.8, -p.z / L) * H;
      if (v.z > -1.3 && !lane.ballOff) v.z = -1.3;     // 무거운 공은 핀 사이에서도 멈추지 않고 밀고 나간다
      if (!lane.armed && p.z < -L + 1.3) lane.arm();
      const edge = DIM.half;
      if (lane.bumper && p.z > -L - DIM.deckBack) {    // 범퍼: 거터에 안 빠지고 튕겨 나온다
        const lim = edge - 0.03;
        if (Math.abs(p.x) > lim && p.x * v.x > 0) { const sp = Math.abs(v.x); v.x = -v.x * 0.6; p.x = Math.sign(p.x) * lim; lane.hookAx *= 0.25; if (lane.onHit) lane.onHit('bumper', sp + 1, p); }
      } else if (Math.abs(p.x) > edge + 0.015 && p.z < -0.25 && p.z > -L - DIM.deckBack) {
        if (lane.firstHitAt == null) {
          lane.state = 'gutter'; lane.gutterSide = Math.sign(p.x);
          bs.collisionFilterMask = 0;
          ball.type = C.Body.KINEMATIC; ball.mass = 0; ball.updateMassProperties();
          if (lane.onGutter) lane.onGutter(lane.gutterSide, p);
        } else if (!lane.ballOff) { lane.ballOff = true; bs.collisionFilterMask = G_PIT | G_PB | G_WALL; }
      }
    }
    if (lane.state === 'gutter') {                      // 거터를 따라 끝까지 굴러간다
      const p = ball.position, v = ball.velocity, gx = lane.gutterSide * (DIM.half + DIM.gutter / 2), gy = DIM.ballR - 0.055;
      const vz = Math.min(v.z, -2.6);
      v.set((gx - p.x) * 9, (gy - p.y) * 14, vz);
      ball.angularVelocity.set(vz / DIM.ballR, 0, 0);
      if (p.z < -L - DIM.deckBack - 0.25) { lane.state = 'pit'; lane.pitAt = lane.time; v.set(0, -1.5, vz * 0.4); }
    }
  });
  world.addEventListener('postStep', () => {
    lane.time += H;
    // 부딪힌 뒤 1.3초부터는 핀을 점점 빨리 가라앉힌다(하염없이 구르지 않게)
    const since = lane.firstHitAt == null ? 0 : lane.time - lane.firstHitAt, calm = smooth(1.3, 2.6, since);
    for (const b of lane.pins) {
      if (!b.active) continue;
      b.linearDamping = DAMP0[0] + calm * 0.8; b.angularDamping = DAMP0[1] + calm * 0.78;
      const p = b.position, off = p.z < -L - DIM.deckBack || Math.abs(p.x) > DIM.half + 0.01;
      if (off !== b.off) { setPinFloor(b, off); b.wakeUp(); }
      if (p.y < -5) { world.removeBody(b); b.active = false; }
    }
    if (lane.state === 'lane' && !lane.ballOff) {     // 무거운 공은 레인에 붙어 구른다(쓰러진 핀을 타고 넘지 않고 밀어낸다)
      const p = ball.position, v = ball.velocity;
      if (p.y > DIM.ballR + 0.001) { p.y = DIM.ballR + 0.001; if (v.y > 0) v.y = 0; }
    }
    if (lane.state === 'lane') {
      const p = ball.position;
      if (p.z < -L - DIM.deckBack || (lane.ballOff && p.y < -0.05)) { lane.state = 'pit'; lane.pitAt = lane.time; bs.collisionFilterMask = G_PIT | G_PB | G_WALL; ball.linearDamping = 0.9; ball.angularDamping = 0.9; }
      else if (lane.time - lane.launchAt > 14) { lane.state = 'pit'; lane.pitAt = lane.time; }      // 어쩌다 멈춘 공
    }
  });
  /* dt 초만큼 진행(안에서는 늘 1/240초 걸음 — 기기가 느려도 결과가 달라지지 않게 걸음 수로만 센다).
     그림은 pose(body, 자리, 돌림) 로 걸음 사이를 부드럽게 이어 받는다 */
  let acc = 0;
  lane.alpha = 1;
  lane.step = dt => {
    acc += Math.min(dt, 0.1);
    let n = 0;
    while (acc >= H && n < 16) { world.step(H); acc -= H; n++; }
    if (n === 16) acc = 0;                            // 너무 밀렸으면 버린다(느려질 뿐 튀지 않는다)
    lane.alpha = acc / H;
    return n;
  };
  lane.pose = (b, outP, outQ) => {
    b.previousPosition.lerp(b.position, lane.alpha, outP);
    b.previousQuaternion.slerp(b.quaternion, lane.alpha, outQ);
  };
  lane.rack();
  return lane;
}

/* ═══════════════════════════════ 점수 규칙 ═══════════════════════════════ */
const mk = n => (n === 0 ? '-' : String(n));
/* 투구 기록(쓰러뜨린 핀 수의 줄) → 프레임별 표시와 누적 점수. nFrames = 10(정식) 또는 3(빠른 판 · 마지막 프레임은 정식의 10프레임처럼 덤 투구) */
export function scoreCard(rolls, nFrames = 10) {
  const frames = []; let i = 0, total = 0, open = false;
  for (let f = 0; f < nFrames; f++) {
    const fr = { marks: [], score: null, total: null, done: false }, a = rolls[i], b = rolls[i + 1], c = rolls[i + 2];
    if (a != null) {
      if (f < nFrames - 1) {
        if (a === 10) { fr.marks = ['X']; fr.done = true; if (b != null && c != null) fr.score = 10 + b + c; i += 1; }
        else {
          fr.marks = [mk(a)];
          if (b != null) { fr.done = true; if (a + b === 10) { fr.marks.push('/'); if (c != null) fr.score = 10 + c; } else { fr.marks.push(mk(b)); fr.score = a + b; } }
          i += 2;
        }
      } else {
        fr.marks.push(a === 10 ? 'X' : mk(a));
        if (b != null) {
          fr.marks.push(a === 10 ? (b === 10 ? 'X' : mk(b)) : (a + b === 10 ? '/' : mk(b)));
          if (a === 10 || a + b === 10) {
            if (c != null) {
              fr.marks.push(a === 10 && b < 10 ? (b + c === 10 ? '/' : mk(c)) : (c === 10 ? 'X' : mk(c)));
              fr.done = true; fr.score = a + b + c;
            }
          } else { fr.done = true; fr.score = a + b; }
        }
        i += 3;
      }
    }
    if (fr.score != null && !open) { total += fr.score; fr.total = total; } else open = true;
    frames.push(fr);
  }
  // soFar = 지금까지 점수(아직 덤이 안 정해진 프레임은 쓰러뜨린 핀 수만 먼저 더해 보여 준다 — 스트라이크를 쳤는데 0점으로 보이지 않게)
  let soFar = 0, j = 0;
  for (let f = 0; f < nFrames; f++) {
    const fr = frames[f], last = f === nFrames - 1, n = last ? 3 : (rolls[j] === 10 ? 1 : 2);
    if (fr.score != null) soFar += fr.score; else for (let k = 0; k < n; k++) soFar += rolls[j + k] || 0;
    j += n;
  }
  return { frames, total, soFar, done: frames[nFrames - 1].done };
}

/* 차례 진행. roll(쓰러진 핀 수) → { mark:'strike'|'spare'|'open', again(같은 사람이 또), fresh(핀 새로 세움), streak(연속 스트라이크), over } */
export class Match {
  constructor(nPlayers = 1, nFrames = 10) {
    this.n = nPlayers; this.nFrames = nFrames; this.rolls = Array.from({ length: nPlayers }, () => []); this.streak = new Array(nPlayers).fill(0);
    this.cur = 0; this.frame = 0; this.ball = 0; this.fr = []; this.over = false;
  }
  get lastFrame() { return this.frame === this.nFrames - 1; }
  roll(pins) {
    const p = this.cur, fr = this.fr, last = this.lastFrame, res = { player: p, frame: this.frame, ball: this.ball, pins, mark: 'open', again: false, fresh: false };
    this.rolls[p].push(pins); fr.push(pins);
    if (!last) {
      if (fr.length === 1) { if (pins === 10) res.mark = 'strike'; else res.again = true; }
      else if (fr[0] + fr[1] === 10) res.mark = 'spare';
    } else if (fr.length === 1) {
      res.again = true; if (pins === 10) { res.mark = 'strike'; res.fresh = true; }
    } else if (fr.length === 2) {
      if (fr[0] === 10) { res.again = true; if (pins === 10) { res.mark = 'strike'; res.fresh = true; } }
      else if (fr[0] + fr[1] === 10) { res.mark = 'spare'; res.again = true; res.fresh = true; }
    } else if (fr[0] === 10 && fr[1] < 10) { if (fr[1] + pins === 10) res.mark = 'spare'; }
    else if (pins === 10) res.mark = 'strike';
    if (res.mark === 'strike') this.streak[p]++; else this.streak[p] = 0;
    res.streak = this.streak[p];
    if (res.again) this.ball++;
    else { this.fr = []; this.ball = 0; this.cur++; if (this.cur >= this.n) { this.cur = 0; this.frame++; if (this.frame >= this.nFrames) this.over = true; } }
    res.over = this.over;
    return res;
  }
  card(p) { return scoreCard(this.rolls[p], this.nFrames); }
  totals() { return this.rolls.map(r => scoreCard(r, this.nFrames).total); }
  soFar() { return this.rolls.map(r => scoreCard(r, this.nFrames).soFar); }
}
