/* ============================================================
   Hulunbuir GT · post.js
   r128-compatible post stack. No CDN, no external URL.
   * minimal EffectComposer / RenderPass / ShaderPass / FullScreenQuad
   * depth-texture SSAO (half / third resolution, independently toggled)
   * UnrealBloom-style dual-filter bloom with adjustable mip levels
   * one final ShaderPass: FXAA + CA + ACES/sRGB + grade + vignette
     + grain + sun glare / cheap radial volumetric light
   ============================================================ */
(function () {
'use strict';

const OR = window.OR = window.OR || {};
const THREE = window.THREE;
if (!THREE) { console.error('[Post] THREE is missing'); return; }

/* ---------------- shared fullscreen triangle ---------------- */
const fsGeom = new THREE.BufferGeometry();
fsGeom.setAttribute('position', new THREE.Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3));
fsGeom.setAttribute('uv', new THREE.Float32BufferAttribute([0, 2, 0, 0, 2, 0], 2));
const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

class FullScreenQuad {
  constructor(material) {
    this.mesh = new THREE.Mesh(fsGeom, material);
    this.mesh.frustumCulled = false;
  }
  render(renderer) { renderer.render(this.mesh, fsCam); }
  get material() { return this.mesh.material; }
  set material(v) { this.mesh.material = v; }
}

class Pass {
  constructor() {
    this.enabled = true;
    this.needsSwap = true;
    this.clear = false;
    this.renderToScreen = false;
  }
  setSize() {}
  render() {}
}

/* ---------------- minimal EffectComposer ---------------- */
class EffectComposer {
  constructor(renderer, renderTarget) {
    this.renderer = renderer;
    this.passes = [];
    this.renderToScreen = true;
    this._pixelRatio = 1;
    if (!renderTarget) throw new Error('EffectComposer: renderTarget required');
    this.renderTarget1 = renderTarget;
    this.renderTarget2 = renderTarget.clone();
    this.writeBuffer = this.renderTarget1;
    this.readBuffer = this.renderTarget2;
    this._width = 1;
    this._height = 1;
  }
  addPass(pass) {
    this.passes.push(pass);
    pass.setSize(this._width * this._pixelRatio, this._height * this._pixelRatio);
  }
  isLastEnabledPass(index) {
    for (let i = index + 1; i < this.passes.length; i++) if (this.passes[i].enabled) return false;
    return true;
  }
  setPixelRatio(pr) {
    this._pixelRatio = pr;
    this.setSize(this._width, this._height);
  }
  setSize(w, h) {
    this._width = Math.max(1, w | 0);
    this._height = Math.max(1, h | 0);
    const ew = Math.max(1, Math.floor(this._width * this._pixelRatio));
    const eh = Math.max(1, Math.floor(this._height * this._pixelRatio));
    this.renderTarget1.setSize(ew, eh);
    this.renderTarget2.setSize(ew, eh);
    for (let i = 0; i < this.passes.length; i++) this.passes[i].setSize(ew, eh);
  }
  render(dt) {
    const renderer = this.renderer;
    const oldTarget = renderer.getRenderTarget();
    for (let i = 0; i < this.passes.length; i++) {
      const pass = this.passes[i];
      if (!pass.enabled) continue;
      pass.renderToScreen = this.renderToScreen && this.isLastEnabledPass(i);
      pass.render(renderer, this.writeBuffer, this.readBuffer, dt);
      if (pass.needsSwap) {
        const t = this.readBuffer;
        this.readBuffer = this.writeBuffer;
        this.writeBuffer = t;
      }
    }
    renderer.setRenderTarget(oldTarget);
  }
}

/* ---------------- scene pass ---------------- */
class RenderPass extends Pass {
  constructor(scene, camera) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.needsSwap = false;
    this.clear = true;
  }
  render(renderer, writeBuffer, readBuffer) {
    const oldAuto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    if (this.clear) renderer.clear();
    renderer.render(this.scene, this.camera);
    renderer.autoClear = oldAuto;
  }
}

/* ---------------- generic shader pass ---------------- */
class ShaderPass extends Pass {
  constructor(shader) {
    super();
    this.uniforms = THREE.UniformsUtils.clone(shader.uniforms);
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: shader.vertexShader,
      fragmentShader: shader.fragmentShader,
      depthTest: false,
      depthWrite: false
    });
    this.quad = new FullScreenQuad(this.material);
    this.needsSwap = true;
  }
  render(renderer, writeBuffer, readBuffer) {
    this.uniforms.tDiffuse.value = readBuffer.texture;
    const oldAuto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
    renderer.autoClear = oldAuto;
  }
}

/* ---------------- bloom shaders ---------------- */
const brightShader = {
  uniforms: {
    tDiffuse: { value: null },
    threshold: { value: 1.0 },
    knee: { value: 0.22 }
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float threshold;
    uniform float knee;
    varying vec2 vUv;
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = max(c.r, max(c.g, c.b));
      float soft = clamp((l - threshold + knee) / (2.0 * knee + 1e-5), 0.0, 1.0);
      soft = soft * soft * knee;
      float w = max(soft, l - threshold) / max(l, 1e-5);
      gl_FragColor = vec4(c * w, 1.0);
    }`
};

const blurShader = {
  uniforms: {
    tDiffuse: { value: null },
    direction: { value: new THREE.Vector2(1, 0) },
    texelSize: { value: new THREE.Vector2(1, 1) }
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 direction;
    uniform vec2 texelSize;
    varying vec2 vUv;
    void main(){
      vec2 s = direction * texelSize;
      vec3 c = texture2D(tDiffuse, vUv).rgb * 0.2270270270;
      c += texture2D(tDiffuse, vUv + s * 1.3846153846).rgb * 0.3162162162;
      c += texture2D(tDiffuse, vUv - s * 1.3846153846).rgb * 0.3162162162;
      c += texture2D(tDiffuse, vUv + s * 3.2307692308).rgb * 0.0702702703;
      c += texture2D(tDiffuse, vUv - s * 3.2307692308).rgb * 0.0702702703;
      gl_FragColor = vec4(c, 1.0);
    }`
};

const bloomCompositeShader = {
  uniforms: {
    t0: { value: null }, t1: { value: null }, t2: { value: null }, t3: { value: null }, t4: { value: null },
    uLevels: { value: 5.0 },
    uStrength: { value: 0.35 },
    uTint: { value: new THREE.Color(0xffe8c8) }
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D t0, t1, t2, t3, t4;
    uniform float uLevels;
    uniform float uStrength;
    uniform vec3 uTint;
    varying vec2 vUv;
    void main(){
      vec3 c = texture2D(t0, vUv).rgb;
      if (uLevels > 1.5) c += texture2D(t1, vUv).rgb * 0.82;
      if (uLevels > 2.5) c += texture2D(t2, vUv).rgb * 0.64;
      if (uLevels > 3.5) c += texture2D(t3, vUv).rgb * 0.46;
      if (uLevels > 4.5) c += texture2D(t4, vUv).rgb * 0.30;
      gl_FragColor = vec4(c * uStrength * uTint, 1.0);
    }`
};

function makeTarget(w, h, type) {
  const rt = new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: type,
    depthBuffer: false,
    stencilBuffer: false
  });
  rt.texture.generateMipmaps = false;
  return rt;
}

class BloomPass extends Pass {
  constructor(hdr) {
    super();
    this.needsSwap = false;
    this.type = hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.resolutionScale = 0.5;
    this.levels = 5;
    this.queue = [];
    this.texel = new THREE.Vector2(1, 1);
    this.blackTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
    this.blackTex.needsUpdate = true;
    this.brightTarget = makeTarget(1, 1, this.type);
    this.h = [];
    this.v = [];
    for (let i = 0; i < 5; i++) {
      this.h.push(makeTarget(1, 1, this.type));
      this.v.push(makeTarget(1, 1, this.type));
    }
    this.brightMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(brightShader.uniforms),
      vertexShader: brightShader.vertexShader,
      fragmentShader: brightShader.fragmentShader,
      depthTest: false, depthWrite: false
    });
    this.blurMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(blurShader.uniforms),
      vertexShader: blurShader.vertexShader,
      fragmentShader: blurShader.fragmentShader,
      depthTest: false, depthWrite: false
    });
    this.compMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(bloomCompositeShader.uniforms),
      vertexShader: bloomCompositeShader.vertexShader,
      fragmentShader: bloomCompositeShader.fragmentShader,
      depthTest: false, depthWrite: false,
      blending: THREE.AdditiveBlending,
      transparent: true
    });
    this.compMat.uniforms.t0.value = this.blackTex;
    this.compMat.uniforms.t1.value = this.blackTex;
    this.compMat.uniforms.t2.value = this.blackTex;
    this.compMat.uniforms.t3.value = this.blackTex;
    this.compMat.uniforms.t4.value = this.blackTex;
    this.quad = new FullScreenQuad(this.brightMat);
    this.strength = 0.35;
    this.threshold = 1.0;
    this.tint = new THREE.Color(0xffe8c8);
    this.enabled = true;
    this._fullW = 1; this._fullH = 1;
  }
  setResolutionScale(s) {
    if (Math.abs(s - this.resolutionScale) < 1e-3) return;
    this.resolutionScale = s;
    this.setSize(this._fullW, this._fullH);
  }
  setLevels(n) {
    n = Math.max(2, Math.min(5, n | 0));
    if (n === this.levels) return;
    this.levels = n;
    this.compMat.uniforms.uLevels.value = n;
  }
  setThreshold(t) {
    this.threshold = t;
    this.brightMat.uniforms.threshold.value = t;
  }
  setSize(w, h) {
    this._fullW = Math.max(1, w | 0);
    this._fullH = Math.max(1, h | 0);
    let bw = Math.max(2, Math.round(this._fullW * this.resolutionScale));
    let bh = Math.max(2, Math.round(this._fullH * this.resolutionScale));
    this.brightTarget.setSize(bw, bh);
    for (let i = 0; i < 5; i++) {
      this.h[i].setSize(bw, bh);
      this.v[i].setSize(bw, bh);
      bw = Math.max(1, Math.round(bw * 0.5));
      bh = Math.max(1, Math.round(bh * 0.5));
    }
    this.compMat.uniforms.uLevels.value = this.levels;
    this.compMat.uniforms.uStrength.value = this.strength;
    this.compMat.uniforms.uTint.value.copy(this.tint);
  }
  render(renderer, writeBuffer, readBuffer) {
    if (!this.enabled) return;
    const oldAuto = renderer.autoClear;
    renderer.autoClear = false;
    this.brightMat.uniforms.tDiffuse.value = readBuffer.texture;
    this.brightMat.uniforms.threshold.value = this.threshold;
    this.quad.material = this.brightMat;
    renderer.setRenderTarget(this.brightTarget);
    this.quad.render(renderer);

    let input = this.brightTarget;
    for (let i = 0; i < this.levels; i++) {
      const w = this.h[i].width, h = this.h[i].height;
      this.blurMat.uniforms.tDiffuse.value = input.texture;
      this.blurMat.uniforms.direction.value.set(1, 0);
      this.blurMat.uniforms.texelSize.value.set(1 / w, 1 / h);
      this.quad.material = this.blurMat;
      renderer.setRenderTarget(this.h[i]);
      this.quad.render(renderer);

      this.blurMat.uniforms.tDiffuse.value = this.h[i].texture;
      this.blurMat.uniforms.direction.value.set(0, 1);
      this.quad.material = this.blurMat;
      renderer.setRenderTarget(this.v[i]);
      this.quad.render(renderer);
      input = this.v[i];
    }

    const u = this.compMat.uniforms;
    u.t0.value = this.v[0].texture;
    u.t1.value = this.levels > 1 ? this.v[1].texture : this.blackTex;
    u.t2.value = this.levels > 2 ? this.v[2].texture : this.blackTex;
    u.t3.value = this.levels > 3 ? this.v[3].texture : this.blackTex;
    u.t4.value = this.levels > 4 ? this.v[4].texture : this.blackTex;
    u.uLevels.value = this.levels;
    u.uStrength.value = this.strength;
    u.uTint.value.copy(this.tint);
    this.quad.material = this.compMat;
    renderer.setRenderTarget(readBuffer);
    this.quad.render(renderer);
    renderer.autoClear = oldAuto;
  }
}

/* ---------------- depth-reconstruction SSAO ---------------- */
const ssaoShader = {
  uniforms: {
    tDepth: { value: null },
    uProjInv: { value: new THREE.Matrix4() },
    uProj: { value: new THREE.Matrix4() },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uRadius: { value: 1.25 },
    uBias: { value: 0.018 }
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDepth;
    uniform mat4 uProjInv;
    uniform mat4 uProj;
    uniform vec2 uResolution;
    uniform float uRadius;
    uniform float uBias;
    varying vec2 vUv;

    float hash12(vec2 p){
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }
    vec3 viewPos(vec2 uv, float d){
      vec4 clip = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
      vec4 v = uProjInv * clip;
      return v.xyz / v.w;
    }
    void main(){
      float d = texture2D(tDepth, vUv).x;
      if (d > 0.99999) { gl_FragColor = vec4(1.0); return; }
      vec3 p = viewPos(vUv, d);
      vec3 n = normalize(cross(dFdx(p), dFdy(p)));
      if (n.z < 0.0) n = -n;
      vec3 t = normalize(cross(n, vec3(0.13, 1.0, 0.07)));
      vec3 b = cross(n, t);
      float ang = hash12(vUv * uResolution) * 6.28318530718;
      float ca = cos(ang), sa = sin(ang);
      t = t * ca + b * sa;
      b = cross(n, t);

      float occ = 0.0;
      const int K = 12;
      for (int i = 0; i < 12; i++) {
        float fi = float(i) + 0.5;
        float r = sqrt(fi / 12.0);
        float a = 6.28318530718 * fi / 12.0;
        vec3 k = vec3(cos(a) * r, sin(a) * r, sqrt(max(0.0, 1.0 - r * r)));
        vec3 dir = t * k.x + b * k.y + n * k.z;
        vec3 sp = p + dir * uRadius;
        vec4 clip = uProj * vec4(sp, 1.0);
        vec2 suv = clip.xy / clip.w * 0.5 + 0.5;
        if (suv.x < 0.001 || suv.x > 0.999 || suv.y < 0.001 || suv.y > 0.999) continue;
        float sd = texture2D(tDepth, suv).x;
        if (sd > 0.99999) continue;
        float sz = viewPos(suv, sd).z;
        float range = smoothstep(0.0, 1.0, uRadius / max(abs(sp.z - sz), 0.02));
        if (sz > sp.z + uBias) occ += range;
      }
      float ao = 1.0 - occ / 12.0;
      gl_FragColor = vec4(vec3(ao), 1.0);
    }`
};

class SSAOPass extends Pass {
  constructor(supported) {
    super();
    this.supported = !!supported;
    this.enabled = false;
    this.needsSwap = false;
    this.scale = 0.5;
    this.target = makeTarget(1, 1, THREE.UnsignedByteType);
    this.material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(ssaoShader.uniforms),
      vertexShader: ssaoShader.vertexShader,
      fragmentShader: ssaoShader.fragmentShader,
      depthTest: false, depthWrite: false
    });
    this.material.extensions = { derivatives: true };
    this.quad = new FullScreenQuad(this.material);
    this.camera = null;
    this._fullW = 1; this._fullH = 1;
    this.texture = this.target.texture;
  }
  setScale(s) {
    if (Math.abs(s - this.scale) < 1e-3) return;
    this.scale = s;
    this.setSize(this._fullW, this._fullH);
  }
  setSize(w, h) {
    this._fullW = Math.max(1, w | 0);
    this._fullH = Math.max(1, h | 0);
    const tw = Math.max(1, Math.floor(this._fullW * this.scale));
    const th = Math.max(1, Math.floor(this._fullH * this.scale));
    this.target.setSize(tw, th);
    this.texture = this.target.texture;
    this.material.uniforms.uResolution.value.set(tw, th);
  }
  render(renderer, writeBuffer, readBuffer) {
    if (!this.enabled || !this.supported || !readBuffer.depthTexture || !this.camera) return;
    const u = this.material.uniforms;
    u.tDepth.value = readBuffer.depthTexture;
    u.uProjInv.value.copy(this.camera.projectionMatrixInverse);
    u.uProj.value.copy(this.camera.projectionMatrix);
    const oldAuto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.target);
    this.quad.render(renderer);
    renderer.autoClear = oldAuto;
  }
}

/* ---------------- final grade ---------------- */
const finalShader = {
  uniforms: {
    tDiffuse: { value: null },
    tAO: { value: null },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uTexel: { value: new THREE.Vector2(1, 1) },
    uSunScreen: { value: new THREE.Vector2(0.5, 0.5) },
    uSunVis: { value: 0.0 },
    uSunColor: { value: new THREE.Color(0xffd9a8) },
    uTime: { value: 0.0 },
    uExposure: { value: 1.0 },
    uNight: { value: 0.0 },
    uToneMap: { value: 1.0 },
    uFXAA: { value: 1.0 },
    uCA: { value: 0.0012 },
    uVignette: { value: 0.30 },
    uGrain: { value: 0.022 },
    uAOStrength: { value: 0.46 }
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    precision highp float;
    varying vec2 vUv;
    uniform sampler2D tDiffuse;
    uniform sampler2D tAO;
    uniform vec2 uResolution;
    uniform vec2 uTexel;
    uniform vec2 uSunScreen;
    uniform float uSunVis;
    uniform vec3 uSunColor;
    uniform float uTime;
    uniform float uExposure;
    uniform float uNight;
    uniform float uToneMap;
    uniform float uFXAA;
    uniform float uCA;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uAOStrength;

    float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
    vec3 aces(vec3 x){
      return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
    }
    vec3 toSRGB(vec3 c){
      c = max(c, 0.0);
      vec3 lo = c * 12.92;
      vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
      return mix(hi, lo, step(c, vec3(0.0031308)));
    }
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

    vec3 fxaa(vec2 uv){
      vec3 m = texture2D(tDiffuse, uv).rgb;
      vec3 nw = texture2D(tDiffuse, uv + vec2(-1.0, -1.0) * uTexel).rgb;
      vec3 ne = texture2D(tDiffuse, uv + vec2( 1.0, -1.0) * uTexel).rgb;
      vec3 sw = texture2D(tDiffuse, uv + vec2(-1.0,  1.0) * uTexel).rgb;
      vec3 se = texture2D(tDiffuse, uv + vec2( 1.0,  1.0) * uTexel).rgb;
      float lm = luma(m), lnw = luma(nw), lne = luma(ne), lsw = luma(sw), lse = luma(se);
      float lmin = min(lm, min(min(lnw, lne), min(lsw, lse)));
      float lmax = max(lm, max(max(lnw, lne), max(lsw, lse)));
      if (lmax - lmin < max(0.028, lmax * 0.115)) return m;
      vec2 dir = vec2(-((lnw + lne) - (lsw + lse)), ((lnw + lsw) - (lne + lse)));
      dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + 0.03125), -8.0, 8.0) * uTexel;
      vec3 a = 0.5 * (texture2D(tDiffuse, uv + dir * (1.0 / 3.0 - 0.5)).rgb +
                      texture2D(tDiffuse, uv + dir * (2.0 / 3.0 - 0.5)).rgb);
      vec3 b = a * 0.5 + 0.25 * (texture2D(tDiffuse, uv - dir * 0.5).rgb +
                                 texture2D(tDiffuse, uv + dir * 0.5).rgb);
      float lb = luma(b);
      return (lb < lmin || lb > lmax) ? a : b;
    }

    void main(){
      vec2 uv = vUv;
      vec3 color;
      if (uFXAA > 0.5) color = fxaa(uv);
      else color = texture2D(tDiffuse, uv).rgb;

      float r = length(uv - 0.5);
      if (uCA > 0.00001) {
        vec2 off = (uv - 0.5) * (uCA * 4.0);
        color.r = texture2D(tDiffuse, uv + off).r;
        color.b = texture2D(tDiffuse, uv - off).b;
      }

      float ao = texture2D(tAO, uv).r;
      color *= mix(1.0, ao, uAOStrength);

      if (uSunVis > 0.001) {
        vec2 delta = uSunScreen - uv;
        float dist = length(delta);
        vec3 shafts = vec3(0.0);
        for (int i = 1; i <= 6; i++) {
          vec2 p = uv + delta * (float(i) / 6.0 * 0.62);
          shafts += texture2D(tDiffuse, clamp(p, 0.002, 0.998)).rgb;
        }
        shafts *= (1.0 / 6.0) * uSunVis * smoothstep(1.05, 0.0, dist) * 0.095;
        color += shafts * uSunColor;
      }

      color *= uExposure;
      if (uToneMap > 0.5) color = aces(color);
      color = toSRGB(clamp(color, 0.0, 1.0));

      float l = dot(color, vec3(0.299, 0.587, 0.114));
      color = mix(vec3(l), color, 1.045);
      color = clamp((color - 0.5) * 1.030 + 0.5, 0.0, 1.0);
      color += vec3(-0.006, 0.002, 0.007) * (1.0 - smoothstep(0.0, 0.55, l));
      color += vec3(0.010, 0.004, -0.002) * smoothstep(0.45, 1.0, l);
      color = mix(color, color * vec3(0.84, 0.92, 1.08), uNight * 0.30);

      float vig = smoothstep(0.28, 0.82, length(uv - 0.5));
      color *= 1.0 - uVignette * vig;
      float grain = hash(uv * uResolution + vec2(uTime * 13.0, uTime * 7.0)) - 0.5;
      color += grain * uGrain;
      gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
    }`
};

/* ---------------- manager ---------------- */
const _sunProjected = new THREE.Vector3();
const _white = new Uint8Array([255, 255, 255, 255]);

class PostPipeline {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.time = 0;
    this.quality = 2;
    this.perfLevel = 0;
    this.rw = 1; this.rh = 1; this.pr = 1;
    this.forcedSSAO = null; this.forcedBloom = null; this.forcedFXAA = null;
    this.readQuery();

    const gl = renderer.getContext();
    const isWebGL2 = !!(renderer.capabilities && renderer.capabilities.isWebGL2);
    const depthOK = isWebGL2 || !!gl.getExtension('WEBGL_depth_texture');
    let hdr = false;
    try {
      if (isWebGL2) {
        hdr = !!(gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float'));
      }
    } catch (e) { hdr = false; }
    this.hdr = hdr;
    this.supportsDepth = depthOK;

    renderer.outputEncoding = THREE.LinearEncoding;
    if (hdr) {
      renderer.toneMapping = THREE.NoToneMapping;
    } else {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.0;
    }

    let depthTex = null;
    if (depthOK) {
      depthTex = new THREE.DepthTexture(1, 1);
      depthTex.format = THREE.DepthFormat;
      depthTex.type = THREE.UnsignedShortType;
    }
    const rt = new THREE.WebGLRenderTarget(1, 1, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
      depthTexture: depthTex
    });
    rt.texture.generateMipmaps = false;
    if (depthTex) rt.depthTexture = depthTex;

    this.rt = rt;
    this.composer = new EffectComposer(renderer, rt);
    this.renderPass = new RenderPass(scene, camera);
    this.ssao = new SSAOPass(depthOK);
    this.bloom = new BloomPass(hdr);
    this.finalPass = new ShaderPass(finalShader);
    this.finalPass.material.uniforms.uToneMap.value = hdr ? 1.0 : 0.0;

    this.whiteTex = new THREE.DataTexture(_white, 1, 1, THREE.RGBAFormat);
    this.whiteTex.needsUpdate = true;
    this.finalPass.uniforms.tAO.value = this.whiteTex;

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.ssao);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.finalPass);

    this.setQuality(2);
    this.setSize(window.innerWidth || 1, window.innerHeight || 1, Math.min(window.devicePixelRatio || 1, 2));
  }

  readQuery() {
    try {
      const q = new URLSearchParams(location.search);
      if (q.get('ssao') === '0') this.forcedSSAO = false;
      if (q.get('ssao') === '1') this.forcedSSAO = true;
      if (q.get('bloom') === '0') this.forcedBloom = false;
      if (q.get('bloom') === '1') this.forcedBloom = true;
      if (q.get('fxaa') === '0') this.forcedFXAA = false;
      if (q.get('fxaa') === '1') this.forcedFXAA = true;
    } catch (e) {}
  }

  setSize(w, h, pr) {
    this.pr = Math.max(0.35, Math.min(2, pr || 1));
    this.composer.setPixelRatio(this.pr);
    this.composer.setSize(Math.max(1, w | 0), Math.max(1, h | 0));
    this.rw = Math.max(1, Math.floor(w * this.pr));
    this.rh = Math.max(1, Math.floor(h * this.pr));
    const d = this.rt.depthTexture;
    if (d) {
      if (d.image.width !== this.rw || d.image.height !== this.rh) {
        d.image.width = this.rw;
        d.image.height = this.rh;
        d.needsUpdate = true;
      }
    }
    this.finalPass.uniforms.uResolution.value.set(this.rw, this.rh);
    this.finalPass.uniforms.uTexel.value.set(1 / this.rw, 1 / this.rh);
  }

  setQuality(q) {
    this.quality = Math.max(0, Math.min(2, q | 0));
    this._base = this.quality === 2
      ? { bloom: true, levels: 5, bloomScale: 0.50, ssao: true, ssaoScale: 0.50, fxaa: true, ca: true }
      : this.quality === 1
        ? { bloom: true, levels: 4, bloomScale: 0.44, ssao: false, ssaoScale: 0.5, fxaa: true, ca: true }
        : { bloom: true, levels: 3, bloomScale: 0.34, ssao: false, ssaoScale: 0.5, fxaa: true, ca: false };
    this.perfLevel = 0;
    this.applyOptions();
  }

  setPerfLevel(level) {
    level = Math.max(0, Math.min(13, level | 0));
    if (level === this.perfLevel) return;
    this.perfLevel = level;
    this.applyOptions();
  }

  applyOptions() {
    const b = this._base;
    if (!b) return;
    let ssaoOn = b.ssao;
    let ssaoScale = b.ssaoScale;
    let bloomOn = b.bloom;
    let levels = b.levels;
    let bloomScale = b.bloomScale;
    let ca = b.ca;
    if (this.perfLevel >= 9) ssaoScale = 0.33;
    if (this.perfLevel >= 10) { levels = Math.max(3, levels - 1); bloomScale = Math.max(0.28, bloomScale * 0.82); }
    if (this.perfLevel >= 11) ssaoOn = false;
    if (this.perfLevel >= 12) bloomOn = false;
    if (this.perfLevel >= 13) ca = false;
    if (this.forcedSSAO !== null) ssaoOn = this.forcedSSAO && this.supportsDepth;
    if (this.forcedBloom !== null) bloomOn = this.forcedBloom;
    if (this.forcedFXAA !== null) { /* applied below */ }

    this.ssao.enabled = !!(ssaoOn && this.supportsDepth);
    this.ssao.setScale(ssaoScale);
    this.bloom.enabled = !!bloomOn;
    this.bloom.setLevels(levels);
    this.bloom.setResolutionScale(bloomScale);
    this.bloom.setThreshold(this.hdr ? 1.8 : 0.78);
    this.bloom.strength = this.hdr ? 0.14 : 0.18;
    this.bloom.tint.setHex(0xffe5c2);

    const fxaaOn = this.forcedFXAA !== null ? this.forcedFXAA : b.fxaa;
    this.finalPass.uniforms.uFXAA.value = fxaaOn ? 1 : 0;
    this.finalPass.uniforms.uCA.value = ca ? 0.00115 : 0;
    this.finalPass.uniforms.uAOStrength.value = this.ssao.enabled ? 0.46 : 0;
    this.finalPass.uniforms.tAO.value = this.ssao.enabled ? this.ssao.texture : this.whiteTex;
  }

  render(dt, ctx) {
    this.time += dt;
    this.camera.updateMatrixWorld();
    const u = this.finalPass.uniforms;
    u.uTime.value = this.time;
    if (ctx && ctx.sunWorld) {
      _sunProjected.copy(ctx.sunWorld).project(this.camera);
      const x = _sunProjected.x, y = _sunProjected.y, z = _sunProjected.z;
      u.uSunScreen.value.set(x * 0.5 + 0.5, y * 0.5 + 0.5);
      const vis = z < 1 && x > -1.2 && x < 1.2 && y > -1.2 && y < 1.2 ? 1 : 0;
      u.uSunVis.value = vis * (1.0 - (ctx.night || 0) * 0.85);
      if (ctx.sunColor) u.uSunColor.value.copy(ctx.sunColor);
    } else {
      u.uSunVis.value = 0;
    }
    const night = ctx && ctx.night ? ctx.night : 0;
    u.uNight.value = night;
    u.uExposure.value = this.hdr ? (0.68 + night * 0.14) : 1.0;
    this.ssao.camera = this.camera;
    if (this.ssao.enabled) {
      u.tAO.value = this.ssao.texture;
      u.uAOStrength.value = 0.46;
    } else {
      u.tAO.value = this.whiteTex;
      u.uAOStrength.value = 0;
    }
    this.composer.render(dt);
  }

  getDebug() {
    const passes = [];
    if (this.ssao.enabled) passes.push('SSAO');
    if (this.bloom.enabled) passes.push('Bloom');
    if (this.finalPass.uniforms.uFXAA.value > 0.5) passes.push('FXAA');
    if (this.finalPass.uniforms.uCA.value > 0) passes.push('CA');
    passes.push('Grade');
    return {
      hdr: this.hdr,
      pr: this.pr,
      rw: this.rw,
      rh: this.rh,
      rendererW: this.renderer.domElement ? this.renderer.domElement.width : 0,
      rendererH: this.renderer.domElement ? this.renderer.domElement.height : 0,
      quality: this.quality,
      perfLevel: this.perfLevel,
      passes: passes.join('+')
    };
  }
}

OR.Post = {
  create: function (renderer, scene, camera) { return new PostPipeline(renderer, scene, camera); },
  Pipeline: PostPipeline
};
})();
