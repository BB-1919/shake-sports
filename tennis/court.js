/* tennis/court.js — 테니스 경기장 그림(3D). 밝은 낮 경기장: 하드 코트(또는 잔디 코트) · 꽉 찬 관중석 · 전광판 · 비행선.
 *  하늘 빛 = Poly Haven HDRI(CC0) · 코트 결 · 잔디 · 그물 · 펜스 = ambientCG 재질(CC0) — assets/env · assets/tex.
 *  해(그림자 내는 빛)는 HDRI 속 해 자리에 맞춘다(하늘 그림을 옆으로 돌려 해가 카메라 왼쪽 뒤에서 비치게).
 *  나머지(관중석 · 전광판 · 줄)는 three.js 로 직접 만든다.
 */
import { THREE, canvasTex, glow, mergeGeos, placed, Trail, Sparks, Crowd } from '../shared/stage.js';
import { blobTex } from '../shared/people.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const ASSET = new URL('../assets/', import.meta.url).href;
const TL = new THREE.TextureLoader();
function tex(name, o = {}) {
  const t = TL.load(ASSET + name);
  if (o.srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (o.rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(o.rep[0], o.rep[1]); }
  t.anisotropy = o.aniso || 4;
  return t;
}
const std = (o) => new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.85, metalness: 0 }, o));

/* 하늘 HDRI: 해(가장 밝은 점)를 찾아 원하는 방위로 돌린 뒤 둘레 빛 · 배경으로 쓴다 */
function loadSky(renderer, scene, sun, want = -2.25) {
  return new Promise(res => {
    new RGBELoader().setDataType(THREE.FloatType).load(ASSET + 'env/sky_1k.hdr', t => {
      const { width: W, height: H, data } = t.image;
      let best = -1, bi = 0;
      for (let i = 0; i < W * H; i++) { const l = data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]; if (l > best) { best = l; bi = i; } }
      const bx = bi % W, by = Math.floor(bi / W);
      // 방위 돌리기: 해가 경기장 기준 want 방위(라디안)에 오게 열을 민다
      const lon = (bx + 0.5) / W * Math.PI * 2 - Math.PI, shift = Math.round(((want - lon) / (Math.PI * 2)) * W);
      const out = new Float32Array(data.length);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const s = ((x - shift) % W + W) % W, si = (y * W + s) * 4, di = (y * W + x) * 4; out[di] = data[si]; out[di + 1] = data[si + 1]; out[di + 2] = data[si + 2]; out[di + 3] = 1; }
      const dt = new THREE.DataTexture(out, W, H, THREE.RGBAFormat, THREE.FloatType); dt.mapping = THREE.EquirectangularReflectionMapping; dt.flipY = true;
      dt.colorSpace = THREE.LinearSRGBColorSpace; dt.magFilter = THREE.LinearFilter; dt.minFilter = THREE.LinearFilter; dt.needsUpdate = true;
      const lat = (0.5 - (by + 0.5) / H) * Math.PI;                 // 첫 줄 = 위
      const lon2 = want;
      sun.position.set(Math.cos(lat) * Math.cos(lon2), Math.sin(lat), Math.cos(lat) * Math.sin(lon2)).multiplyScalar(40);
      const pm = new THREE.PMREMGenerator(renderer); const env = pm.fromEquirectangular(dt).texture; pm.dispose();
      scene.environment = env; scene.background = dt; scene.backgroundIntensity = 1.0;
      res({ sunLat: lat, env });
    }, undefined, () => res(null));
  });
}

function courtTex(c, aniso, grass) {
  const W = 20, D = 40, PX = 51.2;
  return canvasTex(1024, 2048, (g, w, h) => {
    const X = x => (x + W / 2) * PX, Z = z => (z + D / 2) * PX;
    if (grass) {
      // 잔디 코트: 깎은 줄무늬(밝고 어두운 띠)
      for (let i = 0; i < 20; i++) { g.fillStyle = i % 2 ? '#5fae4a' : '#6dbd55'; g.fillRect(0, i * h / 20, w, h / 20 + 1); }
      const wear = g.createRadialGradient(w / 2, Z(c.halfLen), 10, w / 2, Z(c.halfLen), 260); wear.addColorStop(0, 'rgba(190,170,110,.55)'); wear.addColorStop(1, 'rgba(190,170,110,0)'); g.fillStyle = wear; g.fillRect(0, 0, w, h);
      const wear2 = g.createRadialGradient(w / 2, Z(-c.halfLen), 10, w / 2, Z(-c.halfLen), 260); wear2.addColorStop(0, 'rgba(190,170,110,.55)'); wear2.addColorStop(1, 'rgba(190,170,110,0)'); g.fillStyle = wear2; g.fillRect(0, 0, w, h);
    } else {
    // 둘레(초록) — 가운데가 살짝 밝다
    const gr = g.createRadialGradient(w / 2, h / 2, 100, w / 2, h / 2, h * 0.62); gr.addColorStop(0, '#34b374'); gr.addColorStop(1, '#218a55'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    // 코트(파랑)
    const bl = g.createLinearGradient(0, Z(-c.halfLen), 0, Z(c.halfLen)); bl.addColorStop(0, '#2f6fe0'); bl.addColorStop(0.5, '#3b82f0'); bl.addColorStop(1, '#2a63d2');
    g.fillStyle = bl; g.fillRect(X(-c.halfWidDouble), Z(-c.halfLen), c.halfWidDouble * 2 * PX, c.halfLen * 2 * PX);
    }
    // 둘레에 큰 글자(장식)
    g.save(); g.fillStyle = 'rgba(255,255,255,.2)'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '400 118px "Black Han Sans","Jua",sans-serif';
    g.fillText('흔들흔들 컵', w / 2, Z(-c.halfLen - 3.3)); g.restore();      // 건너편 끝줄 뒤에만(우리 쪽은 카메라 바로 아래라 글자가 잘려 보인다)
    // 줄
    g.strokeStyle = '#ffffff'; g.lineWidth = 3.4; g.lineCap = 'square';
    const line = (x0, z0, x1, z1) => { g.beginPath(); g.moveTo(X(x0), Z(z0)); g.lineTo(X(x1), Z(z1)); g.stroke(); };
    for (const s of [-1, 1]) { line(-c.halfWidDouble, s * c.halfLen, c.halfWidDouble, s * c.halfLen); line(s * c.halfWidDouble, -c.halfLen, s * c.halfWidDouble, c.halfLen); line(s * c.halfWid, -c.halfLen, s * c.halfWid, c.halfLen); line(-c.halfWid, s * c.serviceLine, c.halfWid, s * c.serviceLine); line(0, s * c.halfLen, 0, s * (c.halfLen - 0.25)); }
    line(0, -c.serviceLine, 0, c.serviceLine);
    // 살짝 얼룩(코트 결)
    for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.035})`; g.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 26, 1.5); }
  }, { aniso });
}
function netTex() {
  return canvasTex(256, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h); g.fillStyle = 'rgba(18,24,40,.38)'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(10,14,26,.75)'; g.lineWidth = 1.2; for (let x = 0; x <= w; x += 8) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } for (let y = 0; y <= h; y += 8) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, 7);
  }, { repeat: true, aniso: 4 });
}
function bannerTex() {
  return canvasTex(2048, 128, (g, w, h) => {
    const cols = ['#ff3b6e', '#ffd23f', '#27c46b', '#2f8bff', '#8a5cff', '#ff8a3c'], words = ['흔들흔들 컵', '나이스 샷!', '파이팅!', '★ ★ ★', '신나게 휘둘러요', '우리 가족 최고'];
    const n = 8, bw = w / n;
    for (let i = 0; i < n; i++) {
      g.fillStyle = cols[i % cols.length]; g.fillRect(i * bw, 0, bw, h);
      g.fillStyle = 'rgba(255,255,255,.16)'; g.beginPath(); g.moveTo(i * bw, h); g.lineTo(i * bw + bw * 0.35, 0); g.lineTo(i * bw + bw * 0.55, 0); g.lineTo(i * bw + bw * 0.2, h); g.fill();
      g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '400 62px "Black Han Sans","Jua",sans-serif'; g.fillText(words[i % words.length], i * bw + bw / 2, h / 2 + 4, bw - 24);
    }
  }, { repeat: true, aniso: 8 });
}
function cloudTex() {
  return canvasTex(256, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    for (let i = 0; i < 9; i++) { const x = 40 + Math.random() * (w - 80), y = 50 + Math.random() * 40, r = 24 + Math.random() * 30; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(0.6, 'rgba(255,255,255,.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill(); }
  });
}
/* 전광판: 점수와 한마디 */
function makeBoard() {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 384;
  const g = cv.getContext('2d'), tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const st = { a: '우리 팀', b: '컴퓨터', pa: '0', pb: '0', ga: 0, gb: 0, msg: '', ca: '#ff4d5e', cb: '#8a5cff', showGames: false };
  const draw = () => {
    g.fillStyle = '#0b1030'; g.fillRect(0, 0, 1024, 384);
    g.fillStyle = 'rgba(255,255,255,.06)'; for (let y = 0; y < 384; y += 8) g.fillRect(0, y, 1024, 2);
    g.textBaseline = 'middle';
    if (st.msg) { g.textAlign = 'center'; g.shadowColor = '#ffe14a'; g.shadowBlur = 34; g.fillStyle = '#ffe14a'; let fs = 190; g.font = '400 ' + fs + 'px "Black Han Sans","Jua",sans-serif'; const tw = g.measureText(st.msg).width; if (tw > 940) { fs = Math.floor(fs * 940 / tw); g.font = '400 ' + fs + 'px "Black Han Sans","Jua",sans-serif'; } g.fillText(st.msg, 512, 200); g.shadowBlur = 0; tex.needsUpdate = true; return; }
    const row = (y, name, col, pts, games) => {
      g.fillStyle = col; g.fillRect(40, y - 62, 18, 124);
      g.textAlign = 'left'; g.fillStyle = '#ffffff'; g.font = '400 96px "Jua",sans-serif'; g.fillText(name, 84, y + 4, 520);
      g.textAlign = 'center'; g.shadowColor = '#ffe14a'; g.shadowBlur = 22; g.fillStyle = '#ffe14a'; g.font = '400 132px "Black Han Sans",sans-serif'; g.fillText(pts, 880, y + 6); g.shadowBlur = 0;
      if (st.showGames) { g.fillStyle = '#9fd0ff'; g.font = '400 104px "Black Han Sans",sans-serif'; g.fillText(String(games), 690, y + 6); }
    };
    row(112, st.a, st.ca, st.pa, st.ga); row(280, st.b, st.cb, st.pb, st.gb);
    g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(40, 194, 944, 3);
    tex.needsUpdate = true;
  };
  return { tex, st, set(o) { let ch = false; for (const k in o) if (st[k] !== o[k]) { st[k] = o[k]; ch = true; } if (ch) draw(); }, redraw: draw };
}

export function buildCourt(stage, sp, o = {}) {
  const c = sp.court, renderer = stage.renderer, aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x8fd0ff);
  const camera = new THREE.PerspectiveCamera(36, 1.44, 0.2, 400);
  const C = { scene, camera, time: 0, pulse: 0, crowds: [] };

  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const hemi = C.hemi = new THREE.HemisphereLight(0xdff1ff, 0x5aa070, 1.25); scene.add(hemi);
  const sun = C.sun = new THREE.DirectionalLight(0xfff1d8, 2.6); sun.position.set(-18, 30, 22); scene.add(sun); scene.add(sun.target);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3;
  const scam = sun.shadow.camera; scam.left = -15; scam.right = 15; scam.top = 24; scam.bottom = -24; scam.near = 1; scam.far = 120; scam.updateProjectionMatrix();
  /* 그림자 품질: 0·1 = 2048 · 2 = 1024 · 3 = 끔 */
  C.setShadow = q => { const on = q < 3, size = q <= 1 ? 2048 : 1024; renderer.shadowMap.enabled = on; sun.castShadow = on; if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } } scene.traverse(m => { if (m.material) m.material.needsUpdate = true; }); };
  C.ready = loadSky(renderer, scene, sun, 2.25).then(r => { if (r) { hemi.intensity = 0.35; C.skyOk = true; for (const cl of C.clouds || []) cl.m.visible = false; if (C.skyDome) C.skyDome.visible = false; } return r; });

  /* 하늘(HDRI 를 못 받았을 때 쓰는 그림): 위는 짙은 파랑, 지평선은 밝게 + 해 */
  {
    const sky = C.skyDome = new THREE.Mesh(new THREE.SphereGeometry(300, 24, 12), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: {},
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vP;
        void main(){ float h = clamp(vP.y, -0.1, 1.0); vec3 top = vec3(0.08, 0.36, 0.95), mid = vec3(0.22, 0.58, 1.0), low = vec3(0.5, 0.78, 1.0);
          vec3 col = mix(low, mid, smoothstep(0.0, 0.16, h)); col = mix(col, top, smoothstep(0.14, 0.8, h));
          vec3 sd = normalize(vec3(-0.42, 0.55, -0.72)); float s = max(dot(normalize(vP), sd), 0.0); col += vec3(1.0, 0.9, 0.6) * (pow(s, 180.0) * 2.6 + pow(s, 12.0) * 0.28);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` }));
    sky.renderOrder = -10; scene.add(sky);
    const ct = cloudTex(); C.clouds = [];
    for (let i = 0; i < 12; i++) {
      const sp2 = new THREE.Sprite(new THREE.SpriteMaterial({ map: ct, transparent: true, opacity: 0.92, depthWrite: false, fog: false }));
      const a = rnd(-1.25, 1.25), d = rnd(110, 190); sp2.position.set(Math.sin(a) * d, rnd(16, 60), -Math.cos(a) * d); const s = rnd(40, 80); sp2.scale.set(s, s * 0.5, 1);
      scene.add(sp2); C.clouds.push({ m: sp2, v: rnd(0.4, 1.1) });
    }
    // 비행선
    const blimp = C.blimp = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), std({ color: 0xffffff })); hull.scale.set(7.5, 2.4, 2.4); blimp.add(hull);
    const band = new THREE.Mesh(new THREE.SphereGeometry(1.005, 20, 6, 0, Math.PI * 2, Math.PI * 0.38, Math.PI * 0.24), std({ color: 0xff3b6e })); band.scale.set(7.5, 2.4, 2.4); blimp.add(band);
    const fin = new THREE.Mesh(mergeGeos([placed(new THREE.BoxGeometry(2.0, 2.6, 0.12), -6.4, 0, 0), placed(new THREE.BoxGeometry(2.0, 0.12, 2.6), -6.4, 0, 0), placed(new THREE.BoxGeometry(2.2, 0.7, 0.9), 0.2, -2.5, 0)]), std({ color: 0x2f8bff })); blimp.add(fin);
    blimp.position.set(-40, 30, -120); scene.add(blimp);
  }

  /* 바닥 · 코트 — 잔디(둘레) + 하드 코트(아크릴 칠 위 고운 모래 결) 또는 잔디 코트 */
  {
    const grassC = tex('tex/grass_c.jpg', { srgb: true, rep: [70, 70], aniso }), grassN = tex('tex/grass_n.jpg', { rep: [70, 70], aniso });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), std({ map: grassC, normalMap: grassN, normalScale: new THREE.Vector2(0.8, 0.8), color: 0x9fd89a, roughness: 0.95 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02; ground.receiveShadow = true; scene.add(ground);
    const courtN = tex('tex/court_n.jpg', { rep: [26, 52], aniso }), courtR = tex('tex/court_r.jpg', { rep: [26, 52], aniso });
    const courtMat = C.courtMat = std({ map: courtTex(c, aniso), normalMap: courtN, normalScale: new THREE.Vector2(0.55, 0.55), roughnessMap: courtR, roughness: 0.82 });
    const court = C.courtMesh = new THREE.Mesh(new THREE.PlaneGeometry(20, 40), courtMat); court.rotation.x = -Math.PI / 2; court.receiveShadow = true; scene.add(court);
    /* 잔디 코트로 바꾸기(메뉴) */
    const grassCourtMap = courtTex(c, aniso, true);
    const hardMap = courtMat.map;
    C.setSurface = kind => {
      const grass = kind === 'grass';
      courtMat.map = grass ? grassCourtMap : hardMap; courtMat.normalMap = grass ? grassN : courtN; courtMat.roughnessMap = grass ? null : courtR;
      courtMat.roughness = grass ? 0.95 : 0.82; courtMat.normalScale.setScalar(grass ? 0.9 : 0.55); courtMat.needsUpdate = true;
    };
  }
  /* 네트 — 그물 재질(ambientCG Net004A · 구멍은 알파) + 흰 띠 · 기둥 */
  {
    const g = new THREE.PlaneGeometry(c.netHalf * 2, 1, 16, 1), p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), top = p.getY(i) > 0, y = top ? 0.914 + 0.156 * Math.pow(x / c.netHalf, 2) : 0.02; p.setY(i, y); uv.setY(i, y / 0.12); uv.setX(i, (x + c.netHalf) / 0.12); }
    const nt = tex('tex/net.png', { aniso: 8 }); nt.wrapS = nt.wrapT = THREE.RepeatWrapping;
    const net = new THREE.Mesh(g, std({ map: nt, color: 0x2a3142, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.8 })); net.renderOrder = 2; scene.add(net);
    net.castShadow = true; net.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: nt, alphaTest: 0.35 });
    const band = []; for (let i = 0; i < 24; i++) { const x0 = -c.netHalf + i / 24 * c.netHalf * 2, x1 = -c.netHalf + (i + 1) / 24 * c.netHalf * 2, xm = (x0 + x1) / 2, y = 0.914 + 0.156 * Math.pow(xm / c.netHalf, 2); band.push(placed(new THREE.BoxGeometry(x1 - x0 + 0.01, 0.07, 0.03), xm, y - 0.03, 0)); }
    const bandM = new THREE.Mesh(mergeGeos(band), std({ color: 0xffffff, roughness: 0.6 })); bandM.castShadow = true; scene.add(bandM);
    const posts = mergeGeos([placed(new THREE.CylinderGeometry(0.05, 0.06, 1.12, 12), -c.netHalf, 0.56, 0), placed(new THREE.CylinderGeometry(0.05, 0.06, 1.12, 12), c.netHalf, 0.56, 0)]);
    const pm = new THREE.Mesh(posts, std({ color: 0x1c2a44, metalness: 0.6, roughness: 0.35 })); pm.castShadow = true; scene.add(pm);
  }
  /* 관중석: 양옆과 뒤쪽 */
  {
    const IX = 11.2, IZ = 19.5, ROWS = 6, DEP = 0.95, RISE = 0.55, WALL = 1.25, steps = [], seats = [], fascia = [];
    for (let r = 0; r < ROWS; r++) {
      const y = WALL + r * RISE, off = r * DEP;
      for (const s of [-1, 1]) steps.push(placed(new THREE.BoxGeometry(DEP, y, IZ * 2 + 8), s * (IX + off + DEP / 2), y / 2, -3));
      steps.push(placed(new THREE.BoxGeometry(IX * 2 + ROWS * DEP * 2, y, DEP), 0, y / 2, -(IZ + off + DEP / 2)));
      for (let z = -IZ - 2; z < 17.5; z += 0.72) for (const s of [-1, 1]) seats.push({ x: s * (IX + off + 0.42), y, z: z + rnd(-0.1, 0.1), ry: -s * Math.PI / 2 + rnd(-0.25, 0.25), s: rnd(0.9, 1.12) });
      for (let x = -IX - 1; x <= IX + 1; x += 0.72) seats.push({ x: x + rnd(-0.1, 0.1), y, z: -(IZ + off + 0.42), ry: rnd(-0.25, 0.25), s: rnd(0.9, 1.12) });
    }
    scene.add(new THREE.Mesh(mergeGeos(steps), std({ color: 0xdfe8f6 })));
    const bt = bannerTex();
    const mkBanner = (w, rep) => { const t = bt.clone(); t.needsUpdate = true; t.repeat.set(rep, 1); return new THREE.Mesh(new THREE.PlaneGeometry(w, WALL), new THREE.MeshBasicMaterial({ map: t })); };
    const bL = mkBanner(IZ * 2 + 8, 2.2); bL.rotation.y = Math.PI / 2; bL.position.set(-IX + 0.01, WALL / 2, -3); scene.add(bL);
    const bR = mkBanner(IZ * 2 + 8, 2.2); bR.rotation.y = -Math.PI / 2; bR.position.set(IX - 0.01, WALL / 2, -3); scene.add(bR);
    const bF = mkBanner(IX * 2, 1.1); bF.position.set(0, WALL / 2, -IZ + 0.01); scene.add(bF);
    const crowd = new Crowd(seats, { lite: true, every: 2 }); scene.add(crowd.group); C.crowds.push(crowd);
    // 철망 펜스(ambientCG Fence007A · 구멍은 알파): 건너편 끝줄 뒤 · 양옆 앞쪽 모서리
    {
      const FH = 2.4, ft = tex('tex/fence.png', { aniso: 8 }); ft.wrapS = ft.wrapT = THREE.RepeatWrapping;
      const fm = std({ map: ft, color: 0x9aa7b8, metalness: 0.5, roughness: 0.45, alphaTest: 0.4, side: THREE.DoubleSide });
      const mkF = (w, x, z, ry) => { const g = new THREE.PlaneGeometry(w, FH); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 1.2, uv.getY(i) * FH / 1.2); const m = new THREE.Mesh(g, fm); m.position.set(x, WALL + FH / 2, z); m.rotation.y = ry; m.renderOrder = 1; scene.add(m); return m; };
      mkF(IX * 2, 0, -IZ + 0.05, 0);
      const fp = []; for (let x = -IX; x <= IX + 0.01; x += IX / 4) fp.push(placed(new THREE.CylinderGeometry(0.04, 0.04, FH + 0.1, 8), x, WALL + FH / 2, -IZ + 0.05));
      fp.push(placed(new THREE.CylinderGeometry(0.035, 0.035, IX * 2, 8), 0, WALL + FH, -IZ + 0.05, 0, 0, Math.PI / 2));
      scene.add(new THREE.Mesh(mergeGeos(fp), std({ color: 0x5a6678, metalness: 0.6, roughness: 0.4 })));
    }
    // 지붕(줄무늬 차양)과 깃발
    const topY = WALL + ROWS * RISE + 2.3, roof = [], cols = [0xff3b6e, 0xffffff, 0x2f8bff, 0xffffff, 0xffd23f, 0xffffff];
    for (let i = 0, z = -IZ - 7; z < 18; z += 3, i++) for (const s of [-1, 1]) roof.push({ g: placed(new THREE.BoxGeometry(ROWS * DEP + 1.2, 0.14, 3), s * (IX + ROWS * DEP / 2 + 0.3), topY + 0.15, z + 1.5, 0, 0, -s * 0.1), color: cols[i % cols.length] });
    for (let i = 0, x = -IX - 6; x < IX + 6; x += 3, i++) roof.push({ g: placed(new THREE.BoxGeometry(3, 0.14, ROWS * DEP + 1.2), x + 1.5, topY + 0.15, -(IZ + ROWS * DEP / 2 + 0.3), -0.1), color: cols[(i + 1) % cols.length] });
    scene.add(new THREE.Mesh(mergeGeos(roof), std({ vertexColors: true })));
    const poles = [], flags = [], fc = [0xff3b6e, 0xffd23f, 0x27c46b, 0x2f8bff];
    for (let i = 0, z = -IZ - 5; z < 17; z += 6, i++) for (const s of [-1, 1]) {
      const x = s * (IX + ROWS * DEP + 0.6);
      poles.push(placed(new THREE.CylinderGeometry(0.05, 0.05, 2.6, 6), x, topY + 1.4, z));
      const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([x, topY + 2.6, z, x, topY + 1.8, z, x, topY + 2.2, z + 1.5], 3)); tri.setAttribute('normal', new THREE.Float32BufferAttribute([1, 0, 0, 1, 0, 0, 1, 0, 0], 3));
      flags.push({ g: tri, color: fc[(i + (s > 0 ? 1 : 0)) % 4] });
    }
    scene.add(new THREE.Mesh(mergeGeos(poles), std({ color: 0xffffff })));
    scene.add(new THREE.Mesh(mergeGeos(flags), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    // 전광판(뒤쪽 가운데 위)
    const board = C.board = makeBoard();
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(10.6, 3.98), new THREE.MeshBasicMaterial({ map: board.tex, color: new THREE.Color(1.35, 1.35, 1.35) }));
    scr.position.set(0, topY + 2.6, -(IZ + ROWS * DEP + 1.2)); scr.rotation.x = 0.12; scene.add(scr);
    const frame = new THREE.Mesh(mergeGeos([placed(new THREE.BoxGeometry(11.3, 4.6, 0.5), 0, topY + 2.6, -(IZ + ROWS * DEP + 1.5), 0.12), placed(new THREE.BoxGeometry(0.5, topY + 1.2, 0.5), -4.2, (topY + 1.2) / 2, -(IZ + ROWS * DEP + 1.7)), placed(new THREE.BoxGeometry(0.5, topY + 1.2, 0.5), 4.2, (topY + 1.2) / 2, -(IZ + ROWS * DEP + 1.7))]), std({ color: 0x1c2a55 }));
    scene.add(frame);
    // 조명탑 넷
    const tower = [], lamps = [];
    for (const [x, z] of [[-IX - ROWS * DEP - 1.5, -IZ - ROWS * DEP - 1.5], [IX + ROWS * DEP + 1.5, -IZ - ROWS * DEP - 1.5], [-IX - ROWS * DEP - 1.5, 6], [IX + ROWS * DEP + 1.5, 6]]) {
      tower.push(placed(new THREE.CylinderGeometry(0.22, 0.3, 16, 8), x, 8, z)); tower.push(placed(new THREE.BoxGeometry(3.4, 1.8, 0.4), x, 16.6, z, 0, Math.atan2(-x, -z + 1)));
      for (let i = 0; i < 8; i++) lamps.push(placed(new THREE.SphereGeometry(0.26, 8, 6), x + ((i % 4) - 1.5) * 0.75 * Math.cos(Math.atan2(-x, -z + 1)), 16.2 + Math.floor(i / 4) * 0.8, z - ((i % 4) - 1.5) * 0.75 * Math.sin(Math.atan2(-x, -z + 1))));
    }
    scene.add(new THREE.Mesh(mergeGeos(tower), std({ color: 0x4a5a78 })));
    scene.add(new THREE.Mesh(mergeGeos(lamps), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfffbe8).multiplyScalar(2.6) })));
  }
  /* 심판 의자 · 의자 · 파라솔 */
  {
    const dark = std({ color: 0x24406e }), parts = [];
    const ux = -c.netHalf - 1.3;
    for (const [dx, dz] of [[-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]]) parts.push(placed(new THREE.BoxGeometry(0.07, 1.9, 0.07), ux + dx, 0.95, dz));
    parts.push(placed(new THREE.BoxGeometry(0.85, 0.08, 0.85), ux, 1.9, 0)); parts.push(placed(new THREE.BoxGeometry(0.08, 0.8, 0.85), ux - 0.4, 2.3, 0));
    for (let i = 0; i < 4; i++) parts.push(placed(new THREE.BoxGeometry(0.75, 0.05, 0.06), ux, 0.4 + i * 0.4, 0.36));
    scene.add(new THREE.Mesh(mergeGeos(parts), dark));
    const ump = new Crowd([{ x: ux - 0.05, y: 1.95, z: 0, ry: Math.PI / 2, s: 1.05 }]); scene.add(ump.group); C.crowds.push(ump);
    const par = (x, z, col) => { const g = new THREE.Group(); g.add(new THREE.Mesh(placed(new THREE.CylinderGeometry(0.03, 0.03, 2.3, 6), 0, 1.15, 0), std({ color: 0xffffff }))); const top = new THREE.Mesh(new THREE.ConeGeometry(1.25, 0.5, 10), std({ color: col })); top.position.y = 2.45; g.add(top); g.position.set(x, 0, z); scene.add(g); };
    par(ux - 0.2, 0, 0xffd23f); par(c.netHalf + 2.2, 3.2, 0xff3b6e); par(c.netHalf + 2.2, -3.2, 0x2f8bff);
    const bench = [];
    for (const z of [3.2, -3.2]) { bench.push({ g: placed(new THREE.BoxGeometry(0.5, 0.08, 1.8), c.netHalf + 2.2, 0.45, z), color: 0xf2f5fb }); bench.push({ g: placed(new THREE.BoxGeometry(0.08, 0.45, 1.8), c.netHalf + 2.45, 0.7, z), color: 0xf2f5fb }); bench.push({ g: placed(new THREE.BoxGeometry(0.4, 0.42, 0.5), c.netHalf + 2.2, 0.21, z + 1.4), color: 0x2f8bff }); bench.push({ g: placed(new THREE.BoxGeometry(0.3, 0.06, 0.5), c.netHalf + 2.2, 0.52, z - 0.4), color: 0xffd23f }); }
    scene.add(new THREE.Mesh(mergeGeos(bench), std({ vertexColors: true })));
  }

  /* 공 · 그림자 · 꼬리 · 효과 */
  const ballTex = canvasTex(128, 64, (g, w, h) => { g.fillStyle = '#d8ff3a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#ffffff'; g.lineWidth = 5; g.beginPath(); for (let x = 0; x <= w; x += 2) g.lineTo(x, h / 2 + Math.sin(x / w * Math.PI * 4) * h * 0.26); g.stroke(); });
  const ball = C.ball = new THREE.Mesh(new THREE.SphereGeometry(sp.ball.r * 1.35, 20, 14), std({ map: ballTex, emissive: 0x5a7a00, emissiveIntensity: 0.9, roughness: 0.7 })); ball.castShadow = true; scene.add(ball);
  const sg = new THREE.PlaneGeometry(1, 1); sg.rotateX(-Math.PI / 2);
  C.ballShadow = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ map: blobTex(), transparent: true, depthWrite: false })); C.ballShadow.position.y = 0.014; C.ballShadow.renderOrder = -1; scene.add(C.ballShadow);
  C.ballGlow = glow(0xeaff70, 0.9, 0); scene.add(C.ballGlow);
  C.trail = new Trail({ n: 26, width: 0.11, color: 0xf2ff8a, gain: 0.9 }); scene.add(C.trail.mesh);
  C.sparks = new Sparks(220, { size: 0.2 }); scene.add(C.sparks.points);
  /* 칠 때를 알려 주는 동그라미: 안쪽(과녁) + 바깥쪽(줄어드는 고리) */
  const ringG = new THREE.RingGeometry(0.86, 1.0, 40); ringG.rotateX(-Math.PI / 2);
  const mkRing = () => { const m = new THREE.Mesh(ringG, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })); m.position.y = 0.03; m.renderOrder = 1; scene.add(m); return m; };
  C.ringIn = mkRing(); C.ringOut = mkRing();
  /* 튄 자리 먼지 고리 · 맞는 순간 번쩍 고리 */
  C.puffs = [];
  for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(ringG, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false })); m.position.y = 0.02; m.visible = false; scene.add(m); C.puffs.push({ m, t: 1, dur: 0.4, s0: 0.2, s1: 0.9 }); }
  C.puff = (x, y, z, o = {}) => { const p = C.puffs.find(q => q.t >= 1) || C.puffs[0]; p.t = 0; p.dur = o.dur || 0.4; p.s0 = o.s0 || 0.15; p.s1 = o.s1 || 0.85; p.m.position.set(x, y, z); p.m.material.color.set(o.color == null ? 0xffffff : o.color); p.m.material.blending = o.add ? THREE.AdditiveBlending : THREE.NormalBlending; p.a = o.a || 0.7; p.m.rotation.set(o.up ? Math.PI / 2 : 0, 0, 0); p.m.visible = true; };

  const _v = new THREE.Vector3();
  C.update = (dt, fx = 1) => {
    C.time += dt; C.pulse = Math.max(0, C.pulse - dt * 0.8);
    for (const cl of C.clouds) { cl.m.position.x += cl.v * dt; if (cl.m.position.x > 200) cl.m.position.x = -200; }
    C.blimp.position.x += dt * 1.6; if (C.blimp.position.x > 150) C.blimp.position.x = -150;
    C.blimp.position.y = 30 + Math.sin(C.time * 0.3) * 1.5;
    if (fx > 0.2) for (const cr of C.crowds) cr.update(dt, fx);
    C.sparks.update(dt);
    for (const p of C.puffs) { if (p.t >= 1) { p.m.visible = false; continue; } p.t += dt / p.dur; const k = Math.min(1, p.t); p.m.scale.setScalar(p.s0 + (p.s1 - p.s0) * (1 - (1 - k) * (1 - k))); p.m.material.opacity = p.a * (1 - k); }
  };
  C.cheer = (a = 1) => { C.pulse = Math.max(C.pulse, a); for (const cr of C.crowds) cr.cheer(a); };
  return C;
}
