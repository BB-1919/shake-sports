/* shared/rally.js — 라켓 운동 공용 엔진(테니스가 쓰고, 배드민턴 · 탁구가 나중에 같이 쓴다). 그림 · 소리와 무관한 순수 계산.
 *
 *   공     : Ball      — 날아가기 · 바닥에 튀기 · 네트에 걸리기, predict() 로 «어디에 튀고 언제 치면 좋은지» 미리 셈
 *   라켓   : planShot  — 어디로 · 얼마나 빠르게 보낼지 → 처음 속도(네트를 넘게 저절로 띄운다)
 *   판정   : judgeTiming(휘두른 때가 딱 맞았나) · inCourt(안에 떨어졌나) · TennisScore(점수) · RallyScore(○점 먼저 내기 — 배드민턴 · 탁구용)
 *   상대   : Cpu       — 컴퓨터가 어디로 뛰고 어떻게 받아칠지
 *
 * 좌표(m): x = 오른쪽, y = 위, z = 깊이. 네트는 z = 0. 팀 0 은 +z 쪽(화면 앞 · 사람), 팀 1 은 -z 쪽(화면 뒤).
 */
export const SPORTS = {
  tennis: {
    court: { halfLen: 11.885, halfWid: 4.115, halfWidDouble: 5.485, serviceLine: 6.4, netH: 0.95, netHalf: 6.4 },
    ball: { r: 0.1, g: 8.6, drag: 0, bounce: 0.76, grip: 0.66 },
    rule: { bounces: 1, hitY: 0.95 },     // 한 번 튄 뒤, 공이 허리 높이(0.95m)로 올라올 때 친다(거기까지 안 뜨는 공은 가장 높이 뜬 때)
    pace: [11.5, 20],                     // 공 빠르기(약 ~ 강 · m/s)
    reach: 1.7,                           // 라켓이 닿는 거리
    hitWindow: { perfect: 95, good: 210, ok: 400 },     // 딱 맞는 때에서 ± 몇 ms 까지
  },
  // 나중에 더할 것(값만 넣으면 같은 엔진으로 돈다):
  // badminton: { court:{ halfLen: 6.7, halfWid: 2.59, halfWidDouble: 3.05, serviceLine: 1.98, netH: 1.55, netHalf: 3.2 }, ball:{ r: 0.05, g: 9.8, drag: 1.6, bounce: 0, grip: 0 }, rule:{ bounces: 0 }, pace:[14, 30], reach: 1.6, hitWindow:{ perfect: 90, good: 200, ok: 380 } },
  // pingpong:  { court:{ halfLen: 1.37, halfWid: 0.7625, serviceLine: 1.37, netH: 0.1525, netHalf: 0.92, tableY: 0.76 }, ball:{ r: 0.02, g: 9.8, drag: 0.3, bounce: 0.88, grip: 0.9 }, rule:{ bounces: 1 }, pace:[4, 11], reach: 0.9, hitWindow:{ perfect: 70, good: 150, ok: 280 } },
};
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const H = 1 / 240;

/* 씨앗 있는 난수(시험 · 자동 플레이에서 늘 같은 결과가 나오게) */
export function rng(seed = 1) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/* 팀 0(+z) · 팀 1(-z) 의 코트 안인가. box = 'serve-L' | 'serve-R' 이면 그 서비스 칸 안인가(받는 쪽에서 본 왼쪽 · 오른쪽이 아니라 x 부호로: L = x<0) */
export function inCourt(sp, x, z, team, doubles = false, box = null) {
  const c = sp.court, sign = team === 0 ? 1 : -1, zz = z * sign, m = 0.06;          // 줄에 걸치면 안으로 친다
  if (zz < -m) return false;
  if (box) return zz <= c.serviceLine + m && Math.abs(x) <= c.halfWid + m && (box === 'serve-L' ? x <= m : x >= -m);
  return zz <= c.halfLen + m && Math.abs(x) <= (doubles ? c.halfWidDouble : c.halfWid) + m;
}

/* ═══════════════════════════════ 공 ═══════════════════════════════ */
/* 공 회전: spin + = 위로 감아 친 공(회전 걸기 — 빨리 떨어지고 튀면 높이 · 앞으로 뻗음), − = 깎아 친 공(떠서 가고 튀면 낮게 · 느려짐). 0 = 회전 없음(예전 그대로) */
export const spinG = s => (s > 0 ? 3.0 * s : 1.6 * s);
export class Ball {
  constructor(sp) { this.sp = sp; this.p = [0, 1, 0]; this.v = [0, 0, 0]; this.live = false; this.bounces = 0; this.netted = false; this.t = 0; this.by = -1; this.spin = 0; }
  /* 치기: 자리 p 에서 속도 v 로. by = 친 팀 · spin = 회전(위 설명) */
  launch(p, v, by, spin = 0) { this.p = p.slice(); this.v = v.slice(); this.live = true; this.bounces = 0; this.netted = false; this.by = by; this.crossed = false; this.spin = spin || 0; }
  copy(o) { this.p = o.p.slice(); this.v = o.v.slice(); this.live = o.live; this.bounces = o.bounces; this.netted = o.netted; this.by = o.by; this.crossed = o.crossed; this.t = o.t; this.spin = o.spin || 0; return this; }
  /* dt 초 진행. 일어난 일은 out 에 담는다: { type:'bounce', x, z, n, t } · { type:'net', x, y, t } */
  step(dt, out) {
    if (!this.live) return;
    const b = this.sp.ball, c = this.sp.court, p = this.p, v = this.v, floor = (c.tableY || 0) + b.r;
    let left = dt;
    while (left > 1e-9) {
      const h = Math.min(H, left); left -= h; this.t += h;
      v[1] -= (b.g + (this.spin ? spinG(this.spin) : 0)) * h;
      if (b.drag) { const k = Math.max(0, 1 - b.drag * h); v[0] *= k; v[1] *= k; v[2] *= k; }
      const z0 = p[2];
      p[0] += v[0] * h; p[1] += v[1] * h; p[2] += v[2] * h;
      if (!this.netted && z0 * p[2] <= 0 && z0 !== p[2] && Math.abs(p[0]) <= c.netHalf) {            // 네트를 지나는 순간
        if (p[1] < c.netH + b.r * 0.5) {
          this.netted = true; p[2] = z0 > 0 ? 0.06 : -0.06; v[2] = -v[2] * 0.1; v[0] *= 0.3; if (v[1] > 0) v[1] *= 0.3;
          if (out) out.push({ type: 'net', x: p[0], y: p[1], t: this.t });
        } else this.crossed = true;
      }
      if (p[1] < floor && v[1] < 0) {
        const s = this.spin, up = s > 0 ? 1 + 0.16 * s : 1 + 0.3 * s, run = s > 0 ? 1 + 0.08 * s : 1 + 0.12 * s;
        p[1] = floor; v[1] = -v[1] * b.bounce * up; v[0] *= b.grip * run; v[2] *= b.grip * run; this.bounces++; this.spin *= 0.3;
        if (out) out.push({ type: 'bounce', x: p[0], z: p[2], n: this.bounces, t: this.t, speed: Math.abs(v[1]) });
        if (this.bounces > 4 || Math.abs(v[1]) < 0.4) { v[1] = 0; if (this.bounces > 5) this.live = false; }
      }
    }
  }
  /* 앞으로 어떻게 될지 미리 셈한다(공은 그대로 둔다).
     → { bounce:{x,z,t}(첫 바닥) , contact:{x,y,z,t}(치기 좋은 때 — 한 번 튄 뒤 치기 좋은 높이로 올라올 때 / 안 튀는 종목은 그 높이로 내려올 때), second:{t}(두 번째 바닥), net:bool } */
  predict(maxT = 6) {
    const g = new Ball(this.sp).copy(this), ev = [], res = { bounce: null, contact: null, second: null, net: false, apex: g.p[1], high: null }, need = this.sp.rule.bounces, hitY = this.sp.rule.hitY || 1.1;
    const highY = this.sp.rule.highY || 2.5;           // 튀기 전에 머리 위에서 칠 수 있는 높이(스매시) — 높이 뜬 공(로브)이 내려오며 지나는 곳
    let t = 0, lastY = g.p[1], rising = false;
    while (t < maxT && g.live) {
      ev.length = 0; g.step(H * 2, ev); t += H * 2;
      for (const e of ev) {
        if (e.type === 'net') res.net = true;
        if (e.type === 'bounce') { if (!res.bounce) res.bounce = { x: e.x, z: e.z, t }; else if (!res.second) { res.second = { t }; return res; } }
      }
      const y = g.p[1];
      if (!res.bounce) { if (y > res.apex) res.apex = y; if (!res.high && lastY > highY && y <= highY && g.crossed && Math.abs(g.p[2]) > 3.5) res.high = { x: g.p[0], y, z: g.p[2], t }; }
      if (!res.contact) {
        if (need === 0) { if (lastY > hitY && y <= hitY && g.crossed) res.contact = { x: g.p[0], y, z: g.p[2], t }; }
        else if (res.bounce) {
          if (y > lastY) { rising = true; if (y >= hitY) res.contact = { x: g.p[0], y, z: g.p[2], t }; }
          else if (rising && y < lastY) res.contact = { x: g.p[0], y: lastY, z: g.p[2], t: t - H * 2 };
        }
      }
      lastY = y;
    }
    return res;
  }
}

/* ═══════════════════════════════ 라켓: 보낼 곳 → 처음 속도 ═══════════════════════════════
 *  from = [x,y,z] 치는 자리, to = { x, z } 떨어뜨릴 곳, pace = 수평 빠르기(m/s).
 *  네트를 clear(m) 넘게 넘지 못하면 조금씩 더 띄운다(lob = 처음부터 높이 띄우기).                                   */
export function planShot(sp, from, to, pace, o = {}) {
  const b = sp.ball, c = sp.court, floor = (c.tableY || 0) + b.r, dx = to.x - from[0], dz = to.z - from[2], dist = Math.hypot(dx, dz) || 0.01;
  const g = b.g + (o.spin ? spinG(o.spin) : 0);             // 회전 공은 떨어지는 빠르기가 다르다
  let T = dist / Math.max(1, pace) * (o.lob ? 1.55 : 1), v = null;
  const clear = o.clear == null ? 0.35 : o.clear;
  for (let i = 0; i < 24; i++) {
    const vy = (floor - from[1] + 0.5 * g * T * T) / T;
    v = [dx / T, vy, dz / T];
    if (from[2] * to.z >= 0) break;                           // 네트를 안 넘는 공(토스 따위)
    const tn = -from[2] / v[2], yn = from[1] + vy * tn - 0.5 * g * tn * tn;
    if (yn >= c.netH + b.r + clear) break;
    T *= 1.07;
  }
  return v;
}

/* 네트에 걸리는 공(실수) — 네트 자리에서 높이 yNet 을 지나게 친다 */
export function planNetFault(sp, from, x, pace, yNet) {
  const b = sp.ball, dz = -from[2], dx = x - from[0], dist = Math.hypot(dx, dz) || 0.01, tn = dist / Math.max(1, pace);
  const y = yNet == null ? sp.court.netH * 0.62 : yNet;
  return [dx / tn, (y - from[1] + 0.5 * b.g * tn * tn) / tn, dz / tn];
}

/* ═══════════════════════════════ 판정 ═══════════════════════════════ */
/* 휘두른 때가 딱 맞는 때와 몇 ms 차이인가 → 등급. q = 1(딱) ~ 0(겨우) */
export function judgeTiming(deltaMs, w) {
  const a = Math.abs(deltaMs);
  if (a <= w.perfect) return { grade: 'perfect', q: 1, early: deltaMs < 0 };
  if (a <= w.good) return { grade: 'good', q: 0.75 - 0.25 * (a - w.perfect) / (w.good - w.perfect), early: deltaMs < 0 };
  if (a <= w.ok) return { grade: 'ok', q: 0.4 - 0.3 * (a - w.good) / (w.ok - w.good), early: deltaMs < 0 };
  return { grade: 'miss', q: 0, early: deltaMs < 0 };
}

/* 테니스 점수: 0 · 15 · 30 · 40 · 듀스 · 어드밴티지 → 게임. games = 1(한 게임) 또는 3(두 게임 먼저 따면 이김) */
export class TennisScore {
  constructor(games = 1, firstServer = 0) { this.pts = [0, 0]; this.games = [0, 0]; this.need = games >= 3 ? 2 : 1; this.total = games >= 3 ? 3 : 1; this.server = firstServer; this.serveCount = 0; this.over = false; this.winner = -1; this.points = 0; }
  label(team) {
    const a = this.pts[team], b = this.pts[1 - team];
    if (a >= 3 && b >= 3) return a === b ? '40' : a > b ? 'AD' : '40';
    return ['0', '15', '30', '40'][Math.min(a, 3)];
  }
  get deuce() { return this.pts[0] >= 3 && this.pts[0] === this.pts[1]; }
  get adv() { const [a, b] = this.pts; return a >= 3 && b >= 3 && a !== b ? (a > b ? 0 : 1) : -1; }
  /* 누가 한 점만 더 따면 게임(또는 경기)을 가져가나: -1 = 아무도 */
  get gamePoint() { const [a, b] = this.pts; if (a >= 3 && a > b) return 0; if (b >= 3 && b > a) return 1; return -1; }
  get matchPoint() { const g = this.gamePoint; return g >= 0 && this.games[g] === this.need - 1 ? g : -1; }
  /* 서브는 오른쪽(듀스 코트)에서 시작해 한 점마다 좌우를 바꾼다 */
  get serveSide() { return (this.pts[0] + this.pts[1]) % 2 === 0 ? 'R' : 'L'; }
  point(team) {
    if (this.over) return { game: false, match: false };
    this.pts[team]++; this.points++;
    const a = this.pts[team], b = this.pts[1 - team], res = { team, game: false, match: false, deuce: false, adv: -1 };
    if (a >= 4 && a - b >= 2) {
      res.game = true; this.games[team]++; this.pts = [0, 0]; this.server = 1 - this.server; this.serveCount++;
      if (this.games[team] >= this.need) { res.match = true; this.over = true; this.winner = team; }
    } else { res.deuce = this.deuce; res.adv = this.adv; }
    return res;
  }
}
/* ○점을 먼저 내면 이기는 점수(배드민턴 21점 · 탁구 11점 따위 — 나중 게임용) */
export class RallyScore {
  constructor(to = 11, winBy = 2, cap = 0) { this.pts = [0, 0]; this.to = to; this.winBy = winBy; this.cap = cap; this.over = false; this.winner = -1; this.server = 0; }
  point(team) {
    if (this.over) return { match: false };
    this.pts[team]++; this.server = team;
    const a = this.pts[team], b = this.pts[1 - team];
    if ((a >= this.to && a - b >= this.winBy) || (this.cap && a >= this.cap)) { this.over = true; this.winner = team; }
    return { team, match: this.over };
  }
}

/* ═══════════════════════════════ 컴퓨터 상대 ═══════════════════════════════ */
export const LEVELS = {
  easy: { name: '쉬움', speed: 6.4, pace: [0.0, 0.3], err: 0.2, inc: 0.14, aim: 0.3, depth: [5.5, 8.0], serve: 0.2 },
  normal: { name: '보통', speed: 7.4, pace: [0.2, 0.6], err: 0.11, inc: 0.1, aim: 0.6, depth: [6.5, 9.5], serve: 0.45 },
  hard: { name: '어려움', speed: 8.6, pace: [0.45, 0.95], err: 0.05, inc: 0.06, aim: 0.9, depth: [7.5, 10.6], serve: 0.75 },
};
export class Cpu {
  constructor(sp, level = 'easy', rnd = Math.random) { this.sp = sp; this.L = LEVELS[level] || LEVELS.easy; this.level = level; this.rnd = rnd; }
  /* 받아치기를 정한다. ctx = { team(치는 팀), from[x,y,z], foes:[{x,z}](상대 선수 자리), incoming(상대가 친 공의 질 0~1), ran(뛴 거리 m), doubles }
     → { miss: null | 'net' | 'out', to:{x,z}, pace(m/s), lob } */
  decide(ctx) {
    const L = this.L, sp = this.sp, c = sp.court, r = this.rnd, sign = ctx.team === 0 ? -1 : 1;      // 상대 코트는 치는 팀의 반대쪽
    const half = (ctx.doubles ? c.halfWidDouble : c.halfWid) - 0.7;
    // 실수할 가능성: 기본 + 상대가 잘 친 공 + 멀리 뛴 공
    const pErr = clamp(L.err + (ctx.incoming || 0) * L.inc + clamp((ctx.ran || 0) - 3.5, 0, 5) * 0.035, 0, 0.7);
    const power = L.pace[0] + r() * (L.pace[1] - L.pace[0]), pace = sp.pace[0] + (sp.pace[1] - sp.pace[0]) * power;
    // 노리는 곳: 상대가 없는 쪽으로(어려울수록 구석), 쉬울수록 상대 가까이
    let fx = 0; for (const f of ctx.foes) fx += f.x; fx /= ctx.foes.length || 1;
    const away = (fx > 0 ? -1 : 1) * half * (0.45 + 0.55 * r());
    const near = clamp(fx + (r() - 0.5) * 2.2, -half, half);
    let x = r() < L.aim ? away : near;
    const z = sign * (L.depth[0] + r() * (L.depth[1] - L.depth[0]));
    if (r() < pErr) {
      if (r() < 0.45) return { miss: 'net', to: { x, z: sign * 2.5 }, pace: pace * 0.8, lob: false };
      const wide = r() < 0.5;
      return { miss: 'out', to: wide ? { x: (x >= 0 ? 1 : -1) * ((ctx.doubles ? c.halfWidDouble : c.halfWid) + 0.6 + r() * 0.9), z } : { x, z: sign * (c.halfLen + 0.7 + r() * 1.2) }, pace, lob: false };
    }
    return { miss: null, to: { x, z }, pace, lob: false };
  }
  /* 서브: 넣을 칸(box 'L'|'R' = 받는 쪽 코트의 x<0 · x>0)과 빠르기 */
  serve(team, box) {
    const sp = this.sp, c = sp.court, r = this.rnd, sign = team === 0 ? -1 : 1, sx = box === 'L' ? -1 : 1;
    return { to: { x: sx * (0.9 + r() * 2.2), z: sign * (c.serviceLine - 0.9 - r() * 1.6) }, pace: sp.pace[0] + (sp.pace[1] - sp.pace[0]) * (this.L.serve * (0.7 + 0.3 * r())) };
  }
}
