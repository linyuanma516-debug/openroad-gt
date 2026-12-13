/* ============================================================
   Hulunbuir GT · materials.js
   Car paint / glass / metal / carbon / tyre materials and PMREM env.
   r128 only, no external requests.
   ============================================================ */
(function () {
'use strict';

const OR = window.OR = window.OR || {};
const THREE = window.THREE;
if (!THREE) { console.error('[Materials] THREE is missing'); return; }

const M = {
  ready: false,
  envMap: null,
  paintMat: null,
  darkMat: null,
  carbonMat: null,
  glassMat: null,
  chromeMat: null,
  tireMat: null,
  rimMat: null,
  brakeMat: null,
  caliperMat: null,
  headMat: null,
  tailMat: null,
  plateMat: null,
  carGlassMat: null,
  modelMetalMat: null,
  modelCarbonMat: null
};

function makeCanvas(w, h, fn) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  fn(c.getContext('2d'), w, h);
  return c;
}

function canvasTex(canvas, srgb, repeatX, repeatY, aniso) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeatX) t.repeat.set(repeatX, repeatY || repeatX);
  if (srgb) t.encoding = THREE.sRGBEncoding;
  t.anisotropy = aniso || 4;
  return t;
}

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/* ---------- fine metallic flake normal / roughness ---------- */
function buildFlakeTextures(aniso) {
  const S = 192;
  const rnd = mulberry32(0x45a12f);
  const h = new Float32Array(S * S);
  for (let i = 0; i < h.length; i++) h[i] = rnd();
  /* soften one pixel so the flake reads as tiny facets, not TV noise */
  const soft = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const l = (x + S - 1) % S, r = (x + 1) % S;
      const u = (y + S - 1) % S, d = (y + 1) % S;
      soft[i] = h[i] * 0.5 + (h[y * S + l] + h[y * S + r] + h[u * S + x] + h[d * S + x]) * 0.125;
    }
  }
  const nc = document.createElement('canvas');
  nc.width = S; nc.height = S;
  const nctx = nc.getContext('2d');
  const img = nctx.createImageData(S, S);
  const out = img.data;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const l = (x + S - 1) % S, r = (x + 1) % S;
      const u = (y + S - 1) % S, d = (y + 1) % S;
      const dx = (soft[y * S + r] - soft[y * S + l]) * 3.0;
      const dy = (soft[d * S + x] - soft[u * S + x]) * 3.0;
      const nx = -dx, ny = -dy, nz = 1.0;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      const o = (y * S + x) * 4;
      out[o] = (nx * inv * 0.5 + 0.5) * 255;
      out[o + 1] = (ny * inv * 0.5 + 0.5) * 255;
      out[o + 2] = (nz * inv * 0.5 + 0.5) * 255;
      out[o + 3] = 255;
    }
  }
  nctx.putImageData(img, 0, 0);
  const normalTex = canvasTex(nc, false, 22, 22, aniso);
  normalTex.flipY = false;

  const rc = document.createElement('canvas');
  rc.width = S; rc.height = S;
  const rctx = rc.getContext('2d');
  const rimg = rctx.createImageData(S, S);
  const ro = rimg.data;
  for (let i = 0; i < S * S; i++) {
    const v = 196 + Math.round(h[i] * 59);
    const o = i * 4;
    ro[o] = ro[o + 1] = ro[o + 2] = v; ro[o + 3] = 255;
  }
  rctx.putImageData(rimg, 0, 0);
  const roughTex = canvasTex(rc, false, 9, 9, aniso);
  return { normal: normalTex, rough: roughTex };
}

/* ---------- carbon weave ---------- */
function buildCarbonTexture(aniso) {
  const c = makeCanvas(256, 256, function (x) {
    x.fillStyle = '#0b0d10'; x.fillRect(0, 0, 256, 256);
    const cell = 16;
    for (let yy = 0; yy < 256; yy += cell) {
      for (let xx = 0; xx < 256; xx += cell) {
        const alt = ((xx / cell + yy / cell) & 1) === 0;
        x.fillStyle = alt ? '#1b2027' : '#0e1115';
        x.fillRect(xx + 1, yy + 1, cell - 2, cell - 2);
        const g = x.createLinearGradient(xx, yy, xx + cell, yy + cell);
        g.addColorStop(0, 'rgba(255,255,255,0.10)');
        g.addColorStop(0.45, 'rgba(255,255,255,0.015)');
        g.addColorStop(1, 'rgba(0,0,0,0.20)');
        x.fillStyle = g;
        x.fillRect(xx + 2, yy + 2, cell - 4, cell - 4);
      }
    }
    for (let i = 0; i < 8; i++) {
      x.fillStyle = 'rgba(255,255,255,0.025)';
      x.fillRect(0, i * 32, 256, 1);
    }
  });
  return canvasTex(c, true, 6, 6, aniso);
}

/* ---------- fallback rim / plate textures ---------- */
function buildRimTexture(aniso) {
  const c = makeCanvas(256, 256, function (x) {
    const c0 = 128;
    x.fillStyle = '#0d0f12'; x.beginPath(); x.arc(c0, c0, 128, 0, Math.PI * 2); x.fill();
    const lip = x.createRadialGradient(c0, c0, 92, c0, c0, 126);
    lip.addColorStop(0, '#f4f7fa'); lip.addColorStop(0.5, '#c9cfd7'); lip.addColorStop(1, '#767d86');
    x.fillStyle = lip; x.beginPath(); x.arc(c0, c0, 124, 0, Math.PI * 2); x.fill();
    const dish = x.createRadialGradient(c0, c0, 16, c0, c0, 112);
    dish.addColorStop(0, '#2b3037'); dish.addColorStop(1, '#111318');
    x.fillStyle = dish; x.beginPath(); x.arc(c0, c0, 110, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#dbe0e6';
    for (let i = 0; i < 5; i++) {
      x.save(); x.translate(c0, c0); x.rotate(i * Math.PI * 2 / 5);
      for (const off of [-12, 12]) {
        x.save(); x.translate(off, 0); x.rotate(off * 0.006);
        x.beginPath();
        if (x.roundRect) x.roundRect(-7, 24, 14, 88, 6); else x.fillRect(-7, 24, 14, 88);
        x.fill(); x.restore();
      }
      x.restore();
    }
    x.fillStyle = '#23272d'; x.beginPath(); x.arc(c0, c0, 30, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#eceff3'; x.beginPath(); x.arc(c0, c0, 22, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#aeb4bc'; x.beginPath(); x.arc(c0, c0, 15, 0, Math.PI * 2); x.fill();
  });
  return canvasTex(c, true, 1, 1, aniso);
}

function buildPlateTexture(aniso) {
  const c = makeCanvas(128, 32, function (x) {
    x.fillStyle = '#e9e9e6'; x.fillRect(0, 0, 128, 32);
    x.strokeStyle = '#2a2d31'; x.lineWidth = 3; x.strokeRect(1.5, 1.5, 125, 29);
    x.fillStyle = '#202327'; x.font = 'bold 19px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('OPEN GT', 64, 17);
  });
  return canvasTex(c, true, 1, 1, aniso);
}

/* ---------- temporary procedural equirect env for R1 ---------- */
function buildProceduralEnvCanvas() {
  const W = 1024, H = 512;
  return makeCanvas(W, H, function (x) {
    const sky = x.createLinearGradient(0, 0, 0, H * 0.56);
    sky.addColorStop(0, '#173f78');
    sky.addColorStop(0.34, '#4f82b6');
    sky.addColorStop(0.70, '#c9c0a2');
    sky.addColorStop(0.88, '#f7c77e');
    sky.addColorStop(1, '#e8ab5c');
    x.fillStyle = sky; x.fillRect(0, 0, W, H * 0.56);

    /* warm horizon haze */
    const hz = x.createLinearGradient(0, H * 0.45, 0, H * 0.62);
    hz.addColorStop(0, 'rgba(255,213,150,0)');
    hz.addColorStop(0.55, 'rgba(255,201,132,0.52)');
    hz.addColorStop(1, 'rgba(220,167,107,0.10)');
    x.fillStyle = hz; x.fillRect(0, H * 0.45, W, H * 0.17);

    /* low sun */
    const sx = W * 0.64, sy = H * 0.335;
    const sg = x.createRadialGradient(sx, sy, 2, sx, sy, 120);
    sg.addColorStop(0, 'rgba(255,248,226,1)');
    sg.addColorStop(0.045, 'rgba(255,235,190,0.98)');
    sg.addColorStop(0.16, 'rgba(255,213,148,0.50)');
    sg.addColorStop(0.55, 'rgba(252,184,118,0.16)');
    sg.addColorStop(1, 'rgba(248,166,92,0)');
    x.fillStyle = sg; x.fillRect(sx - 140, sy - 140, 280, 280);

    /* layered soft clouds */
    const rnd = mulberry32(0x9e3779b9);
    for (let layer = 0; layer < 3; layer++) {
      for (let i = 0; i < 18; i++) {
        const cx = rnd() * W;
        const cy = H * (0.19 + layer * 0.052) + rnd() * H * 0.08;
        const rx = 45 + rnd() * 170;
        const ry = 10 + rnd() * 30;
        const a = 0.09 + rnd() * 0.16;
        const cg = x.createRadialGradient(cx, cy, 1, cx, cy, rx);
        cg.addColorStop(0, 'rgba(255,234,204,' + a + ')');
        cg.addColorStop(0.45, 'rgba(255,209,166,' + (a * 0.55) + ')');
        cg.addColorStop(1, 'rgba(255,198,150,0)');
        x.save();
        x.translate(cx, cy); x.scale(1, ry / rx);
        x.fillStyle = cg; x.beginPath(); x.arc(0, 0, rx, 0, Math.PI * 2); x.fill();
        x.restore();
      }
    }

    /* distant rolling hill silhouette (also provides a reflection edge) */
    x.beginPath();
    x.moveTo(0, H * 0.56);
    let hx = 0, hy = H * 0.535;
    x.lineTo(0, hy);
    while (hx < W) {
      hx += 18 + rnd() * 26;
      hy += (rnd() - 0.46) * 12;
      hy = Math.max(H * 0.515, Math.min(H * 0.575, hy));
      x.lineTo(hx, hy);
    }
    x.lineTo(W, H * 0.56);
    x.lineTo(W, H);
    x.lineTo(0, H);
    x.closePath();
    const hill = x.createLinearGradient(0, H * 0.52, 0, H * 0.68);
    hill.addColorStop(0, '#6c7455');
    hill.addColorStop(0.45, '#4e5c3f');
    hill.addColorStop(1, '#3a4535');
    x.fillStyle = hill; x.fill();

    /* meadow ground lower hemisphere */
    const ground = x.createLinearGradient(0, H * 0.56, 0, H);
    ground.addColorStop(0, '#6c6a45');
    ground.addColorStop(0.32, '#4c5132');
    ground.addColorStop(1, '#20241c');
    x.fillStyle = ground;
    x.beginPath(); x.rect(0, H * 0.56, W, H * 0.44); x.fill();

    /* faint cloud shadow bands on the ground */
    for (let i = 0; i < 14; i++) {
      const cx = rnd() * W, cy = H * (0.62 + rnd() * 0.3);
      const rr = 30 + rnd() * 130;
      const cg = x.createRadialGradient(cx, cy, 0, cx, cy, rr);
      cg.addColorStop(0, 'rgba(0,0,0,0.10)');
      cg.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = cg; x.beginPath(); x.arc(cx, cy, rr, 0, Math.PI * 2); x.fill();
    }
  });
}

function attachEnv(mat, envMap) {
  if (!mat) return mat;
  if (envMap) mat.envMap = envMap;
  return mat;
}

M.init = function (renderer, scene, assets) {
  if (M.ready) {
    if (scene && M.envMap) scene.environment = M.envMap;
    return M;
  }
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 4);

  const flake = buildFlakeTextures(maxAniso);
  const carbonTex = buildCarbonTexture(maxAniso);
  const rimTex = buildRimTexture(maxAniso);
  const plateTex = buildPlateTexture(maxAniso);

  /* PMREM: baked HDR first, procedural equirect fallback for R1 / missing files. */
  let envMap = null;
  let envNight = null;
  function pmremFrom(texture) {
    if (!texture) return null;
    if (!texture.mapping || texture.mapping === THREE.UVMapping) texture.mapping = THREE.EquirectangularReflectionMapping;
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const rt = pmrem.fromEquirectangular(texture);
    pmrem.dispose();
    return rt ? rt.texture : null;
  }
  try {
    if (assets && assets.hdrDay) envMap = pmremFrom(assets.hdrDay);
    else if (assets && assets.textures && assets.textures.skyGolden) envMap = pmremFrom(assets.textures.skyGolden);
    if (!envMap) {
      const envCanvas = buildProceduralEnvCanvas();
      const envTex = new THREE.CanvasTexture(envCanvas);
      envTex.mapping = THREE.EquirectangularReflectionMapping;
      envTex.encoding = THREE.sRGBEncoding;
      envTex.minFilter = THREE.LinearFilter;
      envTex.magFilter = THREE.LinearFilter;
      envTex.generateMipmaps = false;
      envTex.needsUpdate = true;
      envMap = pmremFrom(envTex);
      envTex.dispose();
    }
    if (assets && assets.hdrNight) envNight = pmremFrom(assets.hdrNight);
    if (scene && envMap) scene.environment = envMap;
  } catch (e) {
    console.warn('[Materials] PMREM failed', e && e.message || e);
  }
  M.envDay = envMap;
  M.envNight = envNight || envMap;
  M.envMap = envMap;
  M.assets = assets || null;
  M.nightEnvApplied = false;

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: 0xc0392b, metalness: 0.70, roughness: 0.16,
    clearcoat: 1.0, clearcoatRoughness: 0.035, envMapIntensity: 1.95,
    clearcoatNormalMap: flake.normal,
    clearcoatNormalScale: new THREE.Vector2(0.08, 0.08),
    roughnessMap: flake.rough
  });
  paintMat.color.setHex(0xc0392b).convertSRGBToLinear();
  attachEnv(paintMat, envMap);

  const darkMat = new THREE.MeshStandardMaterial({ color: 0x14161a, metalness: 0.35, roughness: 0.60 });
  const carbonMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, map: carbonTex, metalness: 0.50, roughness: 0.44,
    clearcoat: 0.62, clearcoatRoughness: 0.20, envMapIntensity: 1.25
  });
  attachEnv(carbonMat, envMap);

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x05080c, metalness: 0.20, roughness: 0.05,
    clearcoat: 1.0, clearcoatRoughness: 0.02, envMapIntensity: 1.7
  });
  attachEnv(glassMat, envMap);

  const chromeMat = new THREE.MeshPhysicalMaterial({
    color: 0xd8dce2, metalness: 1.0, roughness: 0.10,
    clearcoat: 0.6, clearcoatRoughness: 0.08, envMapIntensity: 2.2
  });
  attachEnv(chromeMat, envMap);

  const tireMat = new THREE.MeshStandardMaterial({ color: 0x16161a, roughness: 0.95, metalness: 0.0 });
  const rimMat = new THREE.MeshPhysicalMaterial({
    color: 0xd5d9df, metalness: 0.95, roughness: 0.24,
    clearcoat: 0.7, clearcoatRoughness: 0.12, envMapIntensity: 2.0, map: rimTex
  });
  attachEnv(rimMat, envMap);

  const brakeMat = new THREE.MeshStandardMaterial({ color: 0x3a3d42, metalness: 0.85, roughness: 0.45 });
  const caliperMat = new THREE.MeshPhysicalMaterial({
    color: 0xc1121f, metalness: 0.35, roughness: 0.35,
    clearcoat: 0.9, clearcoatRoughness: 0.15, envMapIntensity: 1.4
  });
  attachEnv(caliperMat, envMap);

  const headMat = new THREE.MeshStandardMaterial({
    color: 0x555a60, emissive: 0xfff6dc, emissiveIntensity: 0.15,
    roughness: 0.30, metalness: 0.40
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0x330000, emissive: 0xff1414, emissiveIntensity: 0.55,
    roughness: 0.30, metalness: 0.40
  });
  const plateMat = new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.55, metalness: 0.10 });

  const carGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x07141a, metalness: 0.10, roughness: 0.04, clearcoat: 1.0,
    clearcoatRoughness: 0.02, transparent: true, opacity: 0.34,
    depthWrite: false, envMapIntensity: 2.0, side: THREE.DoubleSide
  });
  attachEnv(carGlassMat, envMap);

  const modelMetalMat = new THREE.MeshPhysicalMaterial({
    color: 0xb9bec6, metalness: 1.0, roughness: 0.22, clearcoat: 0.6,
    clearcoatRoughness: 0.15, envMapIntensity: 2.0
  });
  attachEnv(modelMetalMat, envMap);

  const modelCarbonMat = new THREE.MeshPhysicalMaterial({
    color: 0x14161a, metalness: 0.55, roughness: 0.38, clearcoat: 0.7,
    clearcoatRoughness: 0.20, envMapIntensity: 1.2
  });
  attachEnv(modelCarbonMat, envMap);

  M.paintMat = paintMat;
  M.darkMat = darkMat;
  M.carbonMat = carbonMat;
  M.glassMat = glassMat;
  M.chromeMat = chromeMat;
  M.tireMat = tireMat;
  M.rimMat = rimMat;
  M.brakeMat = brakeMat;
  M.caliperMat = caliperMat;
  M.headMat = headMat;
  M.tailMat = tailMat;
  M.plateMat = plateMat;
  M.carGlassMat = carGlassMat;
  M.modelMetalMat = modelMetalMat;
  M.modelCarbonMat = modelCarbonMat;

  /* ---- environment PBR materials from baked assets ---- */
  if (assets && assets.textures && assets.textures.meadowAlbedo) {
    const T = assets.textures;
    const aniso = maxAniso;
    function rep(t, x, y, wrapS, wrapT) {
      if (!t) return;
      t.wrapS = wrapS || THREE.RepeatWrapping;
      t.wrapT = wrapT || THREE.RepeatWrapping;
      t.repeat.set(x, y);
      t.anisotropy = aniso;
      t.needsUpdate = true;
    }
    rep(T.meadowAlbedo, 170, 170);
    rep(T.meadowNormal, 170, 170);
    rep(T.meadowRough, 170, 170);
    M.groundMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, map: T.meadowAlbedo, normalMap: T.meadowNormal,
      roughnessMap: T.meadowRough, roughness: 1.0, metalness: 0.0,
      normalScale: new THREE.Vector2(0.9, 0.9), dithering: true
    });
    if (T.cloudShadow) {
      T.cloudShadow.wrapS = T.cloudShadow.wrapT = THREE.RepeatWrapping;
      M.groundMat.onBeforeCompile = function (shader) {
        shader.uniforms.uMacro = { value: T.cloudShadow };
        shader.uniforms.uMacroTime = { value: 0 };
        shader.vertexShader = shader.vertexShader.replace('#include <common>',
          '#include <common>\nvarying vec3 vMacroWorld;');
        shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
          '#include <begin_vertex>\nvMacroWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>',
          '#include <common>\nvarying vec3 vMacroWorld;\nuniform sampler2D uMacro;\nuniform float uMacroTime;');
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>',
          '#include <map_fragment>\nfloat macroMask = texture2D(uMacro, vMacroWorld.xz * 0.0018 + vec2(uMacroTime * 0.0007, uMacroTime * 0.0003)).g;\ndiffuseColor.rgb *= mix(0.74, 1.16, macroMask);');
        M.groundMat.userData.shader = shader;
      };
    }
    M.groundTex = { map: T.meadowAlbedo, normal: T.meadowNormal, rough: T.meadowRough };

    rep(T.dirtAlbedo, 1, 1, THREE.ClampToEdgeWrapping, THREE.RepeatWrapping);
    rep(T.dirtNormal, 1, 1, THREE.ClampToEdgeWrapping, THREE.RepeatWrapping);
    rep(T.dirtRough, 1, 1, THREE.ClampToEdgeWrapping, THREE.RepeatWrapping);
    M.roadMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, map: T.dirtAlbedo, normalMap: T.dirtNormal,
      roughnessMap: T.dirtRough, roughness: 1.0, metalness: 0.0,
      normalScale: new THREE.Vector2(0.95, 0.95), dithering: true
    });
    M.roadMat.onBeforeCompile = function (shader) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>',
        '#include <map_fragment>\n' +
        'float rutA = exp(-pow((vUv.x - 0.31) / 0.045, 2.0));\n' +
        'float rutB = exp(-pow((vUv.x - 0.69) / 0.045, 2.0));\n' +
        'float crown = exp(-pow((vUv.x - 0.5) / 0.12, 2.0));\n' +
        'diffuseColor.rgb *= 1.0 - 0.20 * rutA - 0.20 * rutB + 0.06 * crown;');
    };

    const fadeL = T.dirtEdgeFade;
    if (fadeL) {
      fadeL.wrapS = fadeL.wrapT = THREE.ClampToEdgeWrapping;
      fadeL.repeat.set(1, 1); fadeL.offset.set(0, 0); fadeL.needsUpdate = true;
      const fadeR = fadeL.clone();
      fadeR.wrapS = fadeR.wrapT = THREE.ClampToEdgeWrapping;
      fadeR.repeat.set(-1, 1); fadeR.offset.set(1, 0); fadeR.needsUpdate = true;
      M.roadShoulderL = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: T.dirtAlbedo, normalMap: T.dirtNormal,
        roughnessMap: T.dirtRough, alphaMap: fadeL, transparent: true,
        depthWrite: false, roughness: 1.0, metalness: 0.0, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
      });
      M.roadShoulderR = M.roadShoulderL.clone();
      M.roadShoulderR.alphaMap = fadeR;
    }

    rep(T.riverNormal, 5, 2);
    M.waterMat = new THREE.MeshPhysicalMaterial({
      color: 0x12353d, metalness: 0.0, roughness: 0.10,
      clearcoat: 1.0, clearcoatRoughness: 0.05, envMapIntensity: 1.8,
      normalMap: T.riverNormal, normalScale: new THREE.Vector2(0.65, 0.65)
    });
    attachEnv(M.waterMat, envMap);

    rep(T.birchBark, 1, 3);
    M.birchMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: T.birchBark, roughness: 0.92, metalness: 0.0 });
    rep(T.foliageAtlas, 1, 1, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping);
    M.foliageMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, map: T.foliageAtlas, alphaTest: 0.42,
      transparent: false, side: THREE.DoubleSide, roughness: 0.92, metalness: 0.0,
      emissive: 0x1d2808, emissiveIntensity: 0.16
    });
    rep(T.woodPlank, 2, 1);
    M.woodMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: T.woodPlank, roughness: 0.88, metalness: 0.0 });
    rep(T.yurtFelt, 2, 1);
    M.feltMat = new THREE.MeshStandardMaterial({ color: 0xf4ecd8, map: T.yurtFelt, roughness: 1.0, metalness: 0.0 });
    rep(T.wool, 3, 3);
    M.woolMat = new THREE.MeshStandardMaterial({ color: 0xf0eadc, map: T.wool, roughness: 1.0, metalness: 0.0 });
    M.rockMat = new THREE.MeshStandardMaterial({ color: 0x77786a, roughness: 0.95, metalness: 0.0 });
    M.sheepMat = new THREE.MeshStandardMaterial({ color: 0xded8c8, roughness: 0.96, metalness: 0.0 });
    M.horseMat = new THREE.MeshStandardMaterial({ color: 0x3b2a1d, roughness: 0.88, metalness: 0.0 });
    M.reedMat = new THREE.MeshStandardMaterial({ color: 0x7a7338, roughness: 0.95, metalness: 0.0, side: THREE.DoubleSide });
  }

  M.applyNight = function (night, scene) {
    const wantNight = night > 0.55;
    if (wantNight === M.nightEnvApplied) return;
    M.nightEnvApplied = wantNight;
    const env = wantNight ? (M.envNight || M.envDay) : M.envDay;
    M.envMap = env;
    if (scene && env) scene.environment = env;
    const list = [M.paintMat, M.carbonMat, M.glassMat, M.chromeMat, M.rimMat,
      M.caliperMat, M.carGlassMat, M.modelMetalMat, M.modelCarbonMat, M.waterMat];
    for (let i = 0; i < list.length; i++) {
      if (list[i]) { list[i].envMap = env || null; list[i].needsUpdate = true; }
    }
  };

  M.ready = true;
  return M;
};

M.setEnvironment = function (envMap, scene) {
  M.envMap = envMap || null;
  if (scene && envMap) scene.environment = envMap;
  const keys = ['paintMat','carbonMat','glassMat','chromeMat','rimMat','caliperMat','carGlassMat','modelMetalMat','modelCarbonMat'];
  for (let i = 0; i < keys.length; i++) {
    const mat = M[keys[i]];
    if (!mat) continue;
    mat.envMap = envMap || null;
    mat.needsUpdate = true;
  }
};

OR.Materials = M;
})();
