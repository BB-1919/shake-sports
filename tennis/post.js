/* tennis/post.js — 화면 다듬기(three.js 0.160.0 postprocessing)
 *   품질 0: 그림 → 그늘 모으기(GTAO · 화면 절반 크기) → 빛 번짐(UnrealBloom) → 톤매핑(ACES) · sRGB → 마무리(채도 · 가장자리 어둡게 · 번쩍)
 *   품질 1: 그늘 모으기 없이
 *   품질 2 · 3: 다듬기 없이 바로 그린다(톤매핑은 그대로) — 패드가 느리면 품질 조절(Governor)이 여기까지 내린다
 */
import { THREE } from '../shared/stage.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';

const FinishShader = {
  uniforms: { tDiffuse: { value: null }, saturation: { value: 1.08 }, vignette: { value: 0.22 }, flash: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `varying vec2 vUv; uniform sampler2D tDiffuse; uniform float saturation; uniform float vignette; uniform float flash;
    void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb; float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = mix(vec3(l), c, saturation);
      vec2 d = vUv - 0.5; c *= 1.0 - vignette * dot(d, d) * 1.6; c += flash; gl_FragColor = vec4(c, 1.0); }`,
};

export class Post {
  constructor(stage, scene, camera, o = {}) {
    this.stage = stage; this.scene = scene; this.camera = camera; this.q = -1; this.on = false;
    this.look = { saturation: o.saturation || 1.08, vignette: o.vignette == null ? 0.22 : o.vignette, bloom: o.bloom == null ? 0.32 : o.bloom, threshold: o.threshold == null ? 0.92 : o.threshold };
    this.ok = !!stage.hdr;            // 16비트 그림을 못 쓰는 기기는 다듬기 없이
  }
  _build() {
    const r = this.stage.renderer, w = this.stage.pw, h = this.stage.ph;
    const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.stage.pr >= 2 ? 0 : 4 });
    const cp = this.composer = new EffectComposer(r, rt);
    cp.setPixelRatio(1); cp.setSize(w, h);
    cp.addPass(new RenderPass(this.scene, this.camera));
    const ao = this.ao = new GTAOPass(this.scene, this.camera, Math.max(2, w >> 1), Math.max(2, h >> 1));
    ao.blendIntensity = 0.85;
    ao.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.4, thickness: 1.2, scale: 1.0, samples: 12 });
    ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
    const aoSize = ao.setSize.bind(ao); ao.setSize = (W, H) => aoSize(Math.max(2, W >> 1), Math.max(2, H >> 1));     // 화면 절반 크기로 가볍게
    // 그늘 계산용 그림에서는 빛무리 · 꼬리 · 반투명 판(깊이를 안 쓰는 것)을 뺀다 — 안 빼면 공 둘레에 네모 그늘이 생긴다
    const ov = ao.overrideVisibility.bind(ao);
    ao.overrideVisibility = () => { ov(); this.scene.traverse(o => { if (o.visible && (o.isSprite || o.userData.noAO || (o.material && o.material.transparent && o.material.depthWrite === false))) o.visible = false; }); };
    cp.addPass(ao);
    const bl = this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w >> 1, h >> 1), this.look.bloom, 0.45, this.look.threshold);
    cp.addPass(bl);
    cp.addPass(new OutputPass());
    const fin = this.fin = new ShaderPass(FinishShader); cp.addPass(fin);
    this.w = w; this.h = h;
  }
  setQuality(q) {
    this.q = q; this.on = this.ok && q <= 1;
    if (this.on && !this.composer) this._build();
    if (this.ao) this.ao.enabled = q === 0;
    this.resize();
  }
  resize() {
    if (!this.composer || !this.on) return;
    const w = this.stage.pw, h = this.stage.ph;
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h; this.composer.setSize(w, h);
  }
  render(dt) {
    const st = this.stage;
    st.flash = Math.max(0, st.flash - dt * 2.5);
    if (!this.on) { st.renderer.setRenderTarget(null); st.renderer.render(this.scene, this.camera); return; }
    this.resize();
    const u = this.fin.uniforms; u.saturation.value = this.look.saturation; u.vignette.value = this.look.vignette; u.flash.value = st.flash * 0.6;
    this.composer.render(dt);
  }
}
