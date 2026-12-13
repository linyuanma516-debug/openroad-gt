/* ============================================================
   Hulunbuir GT · env.js
   Hulunbuir golden-hour grassland: sky, ground, rolling hills,
   river, birches/elms, yurts, sheep/horses, fence, lele cart,
   instanced wind grass, cloud shadows.
   All heavy elements are static InstancedMesh; wind is shader-side.
   ============================================================ */
(function () {
'use strict';

const OR = window.OR = window.OR || {};
const THREE = window.THREE;
if (!THREE) { console.error('[Env] THREE is missing'); return; }

const TAU = Math.PI * 2;
/* One huge static ground, texture scrolls in world space. 20000/1133.333
   keeps the same 17.65m world tile as the old 3000/170 setup, but there is
   no finite ground edge chasing the car. */
const GROUND_SIZE = 20000;
const GROUND_REPEAT = 1133.333;
const GROUND_TILE = GROUND_SIZE / GROUND_REPEAT;

/* Real 1.6km heightfield around the 2.4km loop. The track corridor is
   flattened to the road profile; the river is carved into a shallow bed. */
const TERRAIN_SIZE = 1600;
const TERRAIN_MIN = -800;
const TERRAIN_SEG = 160;
const TERRAIN_STEP = TERRAIN_SIZE / TERRAIN_SEG;
const TERRAIN_BASE_Y = -1.2;
const RIVER_POINTS = [
  [-205, -150], [-242, -70], [-218, 20], [-265, 115], [-236, 205], [-155, 265]
];
const RIVER_CURVE = new THREE.CatmullRomCurve3(
  RIVER_POINTS.map(function (p) { return new THREE.Vector3(p[0], 0.045, p[1]); }),
  false, 'catmullrom', 0.35
);
const RIVER_SAMPLES = (function () {
  const out = [];
  for (let i = 0; i < 80; i++) out.push(RIVER_CURVE.getPoint(i / 79));
  return out;
})();
const E = { ready: false };

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(0x51f0a7);
function rr(a, b) { return a + rnd() * (b - a); }
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function smoothstep(a, b, x) { const t = clamp((x - a) / (b - a || 1e-9), 0, 1); return t * t * (3 - 2 * t); }
function mix(a, b, t) { return a + (b - a) * t; }

/* simple non-periodic value noise for terrain */
function hash2(ix, iy) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ 0x5bf03635;
  h = Math.imul(h ^ h >>> 13, 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function noise2(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = smoothstep(0, 1, x - ix), fy = smoothstep(0, 1, y - iy);
  return mix(mix(hash2(ix, iy), hash2(ix + 1, iy), fx), mix(hash2(ix, iy + 1), hash2(ix + 1, iy + 1), fx), fy);
}
function fbm2(x, y, oct) {
  let s = 0, a = 1, n = 0, f = 1;
  for (let i = 0; i < oct; i++) { s += noise2(x * f, y * f) * a; n += a; a *= 0.5; f *= 2.03; }
  return s / n;
}
function terrainBase(x, z) {
  const a = fbm2(x * 0.0018 + 3.2, z * 0.0018 - 1.7, 4);
  const b = fbm2(x * 0.0055 - 2.1, z * 0.0055 + 4.3, 3);
  return 1.2 + a * 7.8 + b * 2.2;
}

function mergeGeos(list) {
  const pos = [], nor = [], uv = [];
  for (let i = 0; i < list.length; i++) {
    let g = list[i];
    if (g.index) g = g.toNonIndexed();
    if (!g.attributes.normal) g.computeVertexNormals();
    const p = g.attributes.position.array, n = g.attributes.normal.array;
    const u = g.attributes.uv ? g.attributes.uv.array : null;
    for (let k = 0; k < p.length; k++) pos.push(p[k]);
    for (let k = 0; k < n.length; k++) nor.push(n[k]);
    if (u) for (let k = 0; k < u.length; k++) uv.push(u[k]);
    else for (let k = 0; k < p.length / 3 * 2; k++) uv.push(0);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return out;
}
function xform(geo, x, y, z, rx, ry, rz, sx, sy, sz) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0));
  m.compose(new THREE.Vector3(x || 0, y || 0, z || 0), q, new THREE.Vector3(sx || 1, sy || 1, sz || 1));
  g.applyMatrix4(m);
  return g;
}

/* ---------------- sky ---------------- */
const skyVert = `
varying vec3 vDir;
void main(){
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const skyFrag = `
precision highp float;
varying vec3 vDir;
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform float uNight;
uniform float uTime;
uniform sampler2D uCloud;
uniform float uOpacity;
float hash21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 horizon = vec3(1.10, 0.58, 0.22);
  vec3 peach   = vec3(0.78, 0.46, 0.32);
  vec3 blue    = vec3(0.12, 0.24, 0.42);
  vec3 zenith  = vec3(0.018, 0.055, 0.17);
  vec3 col = mix(horizon, peach, smoothstep(0.0, 0.10, h));
  col = mix(col, blue, smoothstep(0.08, 0.42, h));
  col = mix(col, zenith, smoothstep(0.40, 0.86, h));
  float mu = dot(d, uSunDir);
  float disk = smoothstep(0.99972, 0.99986, mu);
  col += vec3(24.0, 15.0, 6.0) * disk;
  float glow = pow(max(mu, 0.0), 140.0) * 1.45 + pow(max(mu, 0.0), 14.0) * 0.16;
  col += vec3(2.2, 0.95, 0.26) * glow;
  float lon = atan(d.z, d.x) / 6.28318530718 + 0.5;
  float lat = acos(clamp(h, -1.0, 1.0)) / 3.14159265359;
  vec2 cuv = vec2(lon, lat);
  float c1 = texture2D(uCloud, cuv * vec2(1.25, 0.90) + vec2(uTime * 0.0012, 0.0)).a;
  float c2 = texture2D(uCloud, cuv * vec2(2.15, 1.40) + vec2(uTime * 0.0023 + 0.31, 0.07)).a;
  float c3 = texture2D(uCloud, cuv * vec2(3.70, 2.30) + vec2(uTime * 0.0040 + 0.63, 0.13)).a;
  float clouds = clamp(c1 * 0.85 + c2 * 0.55 + c3 * 0.25, 0.0, 1.0);
  clouds *= smoothstep(0.0, 0.035, h) * (1.0 - smoothstep(0.52, 0.60, lat));
  vec3 cloudCol = mix(vec3(1.70, 1.16, 0.70), vec3(2.30, 1.55, 0.86), smoothstep(0.15, 0.55, h));
  col = mix(col, cloudCol, clouds * 0.52);
  col += vec3(0.55, 0.22, 0.045) * pow(1.0 - clamp(h, 0.0, 1.0), 5.0) * 0.55;

  vec3 ncol = mix(vec3(0.003, 0.006, 0.016), vec3(0.008, 0.016, 0.040), clamp(h, 0.0, 1.0));
  vec2 sq = floor(vec2(lon, lat) * vec2(1800.0, 900.0));
  float hs = hash21(sq);
  ncol += vec3(1.0, 1.05, 1.25) * step(0.9975, hs) * (0.55 + 0.45 * sin(uTime * 1.7 + hs * 30.0));
  float band = exp(-pow((d.y * 0.78 + d.z * 0.62) / 0.17, 2.0));
  ncol += vec3(0.045, 0.055, 0.095) * band * (0.7 + 0.3 * sin(lon * 23.0));
  float mm = dot(d, uMoonDir);
  ncol += vec3(0.9, 1.05, 1.35) * smoothstep(0.99945, 0.99982, mm);
  ncol += vec3(0.16, 0.22, 0.38) * pow(max(mm, 0.0), 180.0);
  col = mix(col, ncol, uNight);
  col = mix(vec3(0.05, 0.06, 0.035), col, smoothstep(-0.12, 0.0, h));
  gl_FragColor = vec4(col, uOpacity);
}`;

const daySkyVert = `
varying vec3 vDir;
void main(){
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const daySkyFrag = `
precision highp float;
varying vec3 vDir;
uniform sampler2D uDay;
uniform float uOpacity;
uniform float uSkyGain;
uniform float uSkyOffset;
void main(){
  vec3 d = normalize(vDir);
  float u = atan(d.z, d.x) / 6.28318530718 + 0.5 + uSkyOffset;
  float v = 1.0 - acos(clamp(d.y, -1.0, 1.0)) / 3.14159265359;
  vec3 c = texture2D(uDay, vec2(fract(u), v)).rgb * uSkyGain;
  gl_FragColor = vec4(c, uOpacity);
}`;

const cloudOverlayFrag = `
precision highp float;
varying vec3 vDir;
uniform sampler2D uCloud;
uniform float uTime;
uniform float uOpacity;
void main(){
  vec3 d = normalize(vDir);
  float u = atan(d.z, d.x) / 6.28318530718 + 0.5;
  float v = acos(clamp(d.y, -1.0, 1.0)) / 3.14159265359;
  vec2 uv = vec2(u, v);
  float a1 = texture2D(uCloud, uv * vec2(1.30, 0.95) + vec2(uTime * 0.0016, 0.0)).a;
  float a2 = texture2D(uCloud, uv * vec2(2.30, 1.55) + vec2(uTime * 0.0031 + 0.27, 0.09)).a;
  float a = clamp(a1 * 0.62 + a2 * 0.38, 0.0, 1.0);
  a *= smoothstep(0.0, 0.10, d.y) * (1.0 - smoothstep(0.42, 0.58, v));
  gl_FragColor = vec4(vec3(1.12, 0.82, 0.54), a * uOpacity);
}`;

function buildSky(ctx) {
  const uniforms = {
    uSunDir: { value: new THREE.Vector3(-0.82456, 0.28735, -0.48737).normalize() },
    uMoonDir: { value: new THREE.Vector3(-0.42, 0.46, 0.62).normalize() },
    uNight: { value: 1.0 },
    uTime: { value: 0 },
    uCloud: { value: ctx.assets.textures.cloudLayer },
    uOpacity: { value: 0.0 }
  };
  let dayMesh = null;
  const dayTex = ctx.assets.hdrDay || (ctx.assets.textures && ctx.assets.textures.skyGolden);
  if (dayTex) {
    dayTex.wrapS = THREE.RepeatWrapping;
    dayTex.wrapT = THREE.ClampToEdgeWrapping;
    const dayMat = new THREE.ShaderMaterial({
      uniforms: { uDay: { value: dayTex }, uOpacity: { value: 1.0 }, uSkyGain: { value: 0.34 }, uSkyOffset: { value: 0.386 } },
      vertexShader: daySkyVert,
      fragmentShader: daySkyFrag,
      side: THREE.BackSide,
      depthWrite: false,
      transparent: true,
      fog: false
    });
    dayMesh = new THREE.Mesh(new THREE.SphereGeometry(4180, 64, 32), dayMat);
    dayMesh.renderOrder = -101;
    dayMesh.frustumCulled = false;
    ctx.scene.add(dayMesh);
  }
  const nightMat = new THREE.ShaderMaterial({
    uniforms: uniforms,
    vertexShader: skyVert,
    fragmentShader: skyFrag,
    side: THREE.BackSide,
    depthWrite: false,
    transparent: true,
    opacity: 0,
    fog: false
  });
  const nightMesh = new THREE.Mesh(new THREE.SphereGeometry(4200, 64, 32), nightMat);
  nightMesh.renderOrder = -100;
  nightMesh.frustumCulled = false;
  ctx.scene.add(nightMesh);
  uniforms.uNight.value = 1.0;
  let cloudMesh = null;
  if (ctx.assets.textures.cloudLayer) {
    const cloudUniforms = {
      uCloud: { value: ctx.assets.textures.cloudLayer },
      uTime: { value: 0 },
      uOpacity: { value: 0.16 }
    };
    const cloudMat = new THREE.ShaderMaterial({
      uniforms: cloudUniforms,
      vertexShader: daySkyVert,
      fragmentShader: cloudOverlayFrag,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      fog: false
    });
    cloudMesh = new THREE.Mesh(new THREE.SphereGeometry(4100, 48, 24), cloudMat);
    cloudMesh.renderOrder = -99;
    cloudMesh.frustumCulled = false;
    ctx.scene.add(cloudMesh);
  }
  return { mesh: nightMesh, dayMesh: dayMesh, nightMesh: nightMesh, cloudMesh: cloudMesh, uniforms: uniforms };
}

/* ---------------- ground / hills / river ---------------- */
function buildGround(ctx) {
  const geo = new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE, 1, 1);
  geo.rotateX(-Math.PI / 2);
  /* World-space UVs; one texture tile per GROUND_TILE metres. */
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * GROUND_REPEAT, uv.getY(i) * GROUND_REPEAT);
  }
  uv.needsUpdate = true;
  const mat = ctx.materials.groundMat || new THREE.MeshStandardMaterial({ color: 0x7b7b45, roughness: 1 });
  const maps = [mat.map, mat.normalMap, mat.roughnessMap];
  for (let i = 0; i < maps.length; i++) {
    if (!maps[i]) continue;
    maps[i].wrapS = maps[i].wrapT = THREE.RepeatWrapping;
    maps[i].repeat.set(1, 1);
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.position.y = TERRAIN_BASE_Y;
  ctx.scene.add(mesh);
  return mesh;
}

function buildTerrain(ctx) {
  const S = ctx.samples, N = ctx.N;
  const n = TERRAIN_SEG, size = TERRAIN_SIZE, min = TERRAIN_MIN, step = TERRAIN_STEP;
  const dim = n + 1;
  const heights = new Float32Array(dim * dim);
  for (let j = 0; j <= n; j++) {
    const z = min + j * step;
    for (let i = 0; i <= n; i++) {
      const x = min + i * step;
      const edge = 1 - smoothstep(650, 800, Math.max(Math.abs(x), Math.abs(z)));
      let h = terrainBase(x, z);
      /* Flatten a corridor around the road, matching the track profile. */
      let best = 1e9, trackY = 0;
      for (let k = 0; k < N; k += 2) {
        const dx = x - S[k].x, dz = z - S[k].z;
        const d2 = dx * dx + dz * dz;
        if (d2 < best) { best = d2; trackY = S[k].y; }
      }
      const roadMix = smoothstep(16, 70, Math.sqrt(best));
      h = mix(trackY - 0.12, h, roadMix);
      /* Carve the river bed. */
      let rd = 1e9;
      for (let r = 0; r < RIVER_SAMPLES.length; r++) {
        const dx = x - RIVER_SAMPLES[r].x, dz = z - RIVER_SAMPLES[r].z;
        const d2 = dx * dx + dz * dz;
        if (d2 < rd) rd = d2;
      }
      const river = 1 - smoothstep(17, 58, Math.sqrt(rd));
      h = mix(h, -0.32, river);
      h = mix(TERRAIN_BASE_Y + 0.02, h, edge);
      heights[j * dim + i] = h;
    }
  }
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= n; j++) {
    const z = min + j * step;
    for (let i = 0; i <= n; i++) {
      const x = min + i * step;
      pos.push(x, heights[j * dim + i], z);
      uv.push(x / GROUND_TILE, z / GROUND_TILE);
    }
  }
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * dim + i, b = a + 1, c = a + dim, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, ctx.materials.groundMat || new THREE.MeshStandardMaterial({ color: 0x7b7b45, roughness: 1 }));
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  ctx.scene.add(mesh);

  function heightAt(x, z) {
    const fx = (x - min) / step, fz = (z - min) / step;
    if (fx < 0 || fz < 0 || fx >= n || fz >= n) return TERRAIN_BASE_Y;
    const ix = Math.floor(fx), iz = Math.floor(fz);
    const tx = fx - ix, tz = fz - iz;
    const h00 = heights[iz * dim + ix], h10 = heights[iz * dim + ix + 1];
    const h01 = heights[(iz + 1) * dim + ix], h11 = heights[(iz + 1) * dim + ix + 1];
    return mix(mix(h00, h10, tx), mix(h01, h11, tx), tz);
  }
  return { mesh: mesh, heightAt: heightAt, heights: heights };
}

function buildHills(ctx) {
  const inner = 1200, outer = 3600, rings = 50, segs = 180;
  const pos = [], col = [], idx = [];
  const c1 = new THREE.Color(0x6b7443), c2 = new THREE.Color(0x9b8554), c3 = new THREE.Color(0x5a6c70);
  const tmp = new THREE.Color();
  for (let j = 0; j <= rings; j++) {
    const rt = j / rings;
    const radius = inner + (outer - inner) * (rt * rt);
    for (let i = 0; i <= segs; i++) {
      const a = i / segs * TAU;
      const x = Math.cos(a) * radius, z = Math.sin(a) * radius;
      const base = fbm2(x * 0.0016 + 13.2, z * 0.0016 - 4.1, 5);
      const detail = fbm2(x * 0.006 + 1.7, z * 0.006 + 8.2, 3);
      const rise = smoothstep(inner, inner + 250, radius);
      const y = rise * (5 + base * 34 + detail * 12) + smoothstep(900, 2200, radius) * 20;
      pos.push(x, y, z);
      const far = smoothstep(700, 2400, radius);
      tmp.copy(c1).lerp(c2, smoothstep(0.35, 0.75, base)).lerp(c3, far * 0.45);
      col.push(tmp.r, tmp.g, tmp.b);
    }
  }
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * (segs + 1) + i, b = a + 1, c = a + segs + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, flatShading: false });
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  ctx.scene.add(mesh);
  return mesh;
}

function buildRiver(ctx) {
  const curve = RIVER_CURVE;
  const N = 90, halfW = 15;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    const p = curve.getPoint(t);
    const tan = curve.getTangent(t);
    const nx = tan.z, nz = -tan.x;
    const w = halfW * (0.72 + 0.28 * Math.sin(t * Math.PI));
    pos.push(p.x + nx * w, 0.045, p.z + nz * w, p.x - nx * w, 0.045, p.z - nz * w);
    uv.push(0, t * 8, 1, t * 8);
    if (i < N - 1) {
      const a = i * 2;
      idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mat = ctx.materials.waterMat || new THREE.MeshStandardMaterial({ color: 0x254b4e, roughness: 0.15, metalness: 0.1 });
  const water = new THREE.Mesh(g, mat);
  water.receiveShadow = true;
  ctx.scene.add(water);

  /* low bank ribbon, slightly above ground */
  const bp = [], bu = [], bi = [];
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    const p = curve.getPoint(t);
    const tan = curve.getTangent(t);
    const nx = tan.z, nz = -tan.x;
    const w = halfW * (0.72 + 0.28 * Math.sin(t * Math.PI)) + 5.5;
    bp.push(p.x + nx * w, 0.02, p.z + nz * w, p.x - nx * w, 0.02, p.z - nz * w);
    bu.push(0, t * 14, 1, t * 14);
    if (i < N - 1) { const a = i * 2; bi.push(a, a + 1, a + 3, a, a + 3, a + 2); }
  }
  const bg = new THREE.BufferGeometry();
  bg.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3));
  bg.setAttribute('uv', new THREE.Float32BufferAttribute(bu, 2));
  bg.setIndex(bi); bg.computeVertexNormals();
  const bankMat = new THREE.MeshStandardMaterial({ color: 0x6f6042, roughness: 1, metalness: 0, side: THREE.DoubleSide });
  const bank = new THREE.Mesh(bg, bankMat);
  bank.receiveShadow = true;
  ctx.scene.add(bank);
  return { water: water, curve: curve, mat: mat };
}

/* ---------------- trees ---------------- */
function buildTrees(ctx) {
  const S = ctx.samples, N = ctx.N, nrm = ctx.normals;
  const count = 150;
  const trunkGeo = new THREE.CylinderGeometry(0.13, 0.24, 8.2, 7, 1);
  trunkGeo.translate(0, 4.1, 0);
  const canopyGeo = (function () {
    const geos = [];
    for (let i = 0; i < 3; i++) {
      const g = new THREE.PlaneGeometry(6.4, 7.2, 1, 1);
      g.translate(0, 8.4, 0);
      const m = new THREE.Matrix4().makeRotationY(i * Math.PI / 3);
      g.applyMatrix4(m);
      geos.push(g);
    }
    return mergeGeos(geos);
  })();
  const trunk = new THREE.InstancedMesh(trunkGeo, ctx.materials.birchMat || new THREE.MeshStandardMaterial({ color: 0xded8c8 }), count);
  const canopy = new THREE.InstancedMesh(canopyGeo, ctx.materials.foliageMat || new THREE.MeshStandardMaterial({ color: 0x3f6b2e, side: THREE.DoubleSide }), count);
  trunk.castShadow = true; trunk.receiveShadow = true;
  canopy.castShadow = false; canopy.receiveShadow = true;
  trunk.frustumCulled = false; canopy.frustumCulled = false;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  const col = new THREE.Color();
  const trunkCol = new THREE.Color();
  let placed = 0, guard = 0;
  while (placed < count && guard++ < 4000) {
    const i = (rnd() * N) | 0;
    const side = rnd() < 0.5 ? -1 : 1;
    const off = side * rr(52, 145);
    const p0 = S[i].clone().addScaledVector(nrm[i], off);
    p0.x += rr(-8, 8); p0.z += rr(-8, 8);
    let ok = true;
    for (let k = -4; k <= 4; k++) {
      const q0 = S[(i + k + N) % N];
      if (Math.hypot(p0.x - q0.x, p0.z - q0.z) < 24) { ok = false; break; }
    }
    if (!ok) continue;
    const s = rr(0.72, 1.28);
    e.set(0, rnd() * TAU, 0); q.setFromEuler(e);
    sc.set(s, s * rr(0.9, 1.15), s);
    p.set(p0.x, ctx.heightAt ? ctx.heightAt(p0.x, p0.z) : 0, p0.z); m.compose(p, q, sc);
    trunk.setMatrixAt(placed, m); canopy.setMatrixAt(placed, m);
    trunkCol.setHex(placed % 6 === 0 ? 0x8a6844 : 0xffffff);
    trunk.setColorAt(placed, trunkCol);
    col.setHex(placed % 6 === 0 ? 0x8b8b5a : placed % 5 === 0 ? 0x9a965e : 0xffffff);
    canopy.setColorAt(placed, col);
    placed++;
  }
  trunk.count = canopy.count = placed;
  trunk.instanceMatrix.needsUpdate = true;
  canopy.instanceMatrix.needsUpdate = true;
  if (trunk.instanceColor) trunk.instanceColor.needsUpdate = true;
  if (canopy.instanceColor) canopy.instanceColor.needsUpdate = true;
  ctx.scene.add(trunk); ctx.scene.add(canopy);
  return { trunk: trunk, canopy: canopy, count: placed };
}

/* ---------------- yurts / fence / cart / animals ---------------- */
function buildYurts(ctx) {
  const S = ctx.samples, N = ctx.N, nrm = ctx.normals;
  const felt = ctx.materials.feltMat, wood = ctx.materials.woodMat;
  const glowMat = new THREE.MeshStandardMaterial({ color: 0x403020, emissive: 0xffa24a, emissiveIntensity: 0.25, roughness: 0.7 });
  ctx.userData = ctx.userData || {};
  ctx.userData.yurtGlow = glowMat;
  const groups = [];
  const spots = [[95, 1, 72], [145, -1, 58], [330, -1, 70], [470, 1, 78], [560, 1, 84], [700, -1, 86], [820, 1, 92]];
  for (let si = 0; si < spots.length; si++) {
    const idx = spots[si][0], side = spots[si][1], off = spots[si][2];
    const p0 = S[idx].clone().addScaledVector(nrm[idx], side * off);
    const g = new THREE.Group();
    g.position.set(p0.x, ctx.heightAt ? ctx.heightAt(p0.x, p0.z) : 0, p0.z);
    g.rotation.y = Math.atan2(ctx.tangents[idx].x, ctx.tangents[idx].z) + rr(-0.4, 0.4);
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 5.3, 2.9, 18, 1, true), felt);
    wall.position.y = 1.45; wall.castShadow = true; wall.receiveShadow = true; g.add(wall);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(6.0, 2.1, 18, 1, true), felt);
    roof.position.y = 3.95; roof.castShadow = true; roof.receiveShadow = true; g.add(roof);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.10, 6, 14), wood);
    ring.rotation.x = Math.PI / 2; ring.position.y = 4.95; g.add(ring);
    for (const y of [0.8, 1.9]) {
      const rope = new THREE.Mesh(new THREE.TorusGeometry(5.3, 0.045, 5, 24), wood);
      rope.rotation.x = Math.PI / 2; rope.position.y = y; g.add(rope);
    }
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.25, 2.0, 0.1), wood);
    door.position.set(0, 1.0, 5.2); g.add(door);
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.15, 0.2), wood);
    lintel.position.set(0, 2.1, 5.2); g.add(lintel);
    const window = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.55), glowMat);
    window.position.set(-2.2, 1.5, 4.85); window.rotation.y = -Math.PI / 2; g.add(window);
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.4, 6), wood);
    pipe.position.set(1.2, 5.1, -0.8); pipe.rotation.z = 0.18; g.add(pipe);
    ctx.scene.add(g);
    groups.push(g);
  }
  return groups;
}

function buildAnimals(ctx) {
  const S = ctx.samples, N = ctx.N, nrm = ctx.normals;
  function sheepGeo() {
    const parts = [];
    parts.push(xform(new THREE.SphereGeometry(0.72, 9, 7), 0, 1.0, 0, 0, 0, 0, 1.25, 0.85, 1.55));
    parts.push(xform(new THREE.SphereGeometry(0.30, 7, 5), 0, 1.32, 1.18, 0, 0, 0, 1, 1, 1.2));
    for (const sx of [-0.45, 0.45]) for (const sz of [-0.55, 0.55]) {
      parts.push(xform(new THREE.CylinderGeometry(0.07, 0.06, 0.9, 5), sx, 0.45, sz, 0, 0, 0, 1, 1, 1));
    }
    return mergeGeos(parts);
  }
  function horseGeo() {
    const parts = [];
    parts.push(xform(new THREE.SphereGeometry(0.85, 10, 7), 0, 1.55, 0, 0, 0, 0, 1.0, 0.95, 1.8));
    parts.push(xform(new THREE.CylinderGeometry(0.25, 0.34, 1.7, 7), 0, 2.25, 1.35, 0.65, 0, 0, 1, 1, 1));
    parts.push(xform(new THREE.SphereGeometry(0.34, 7, 5), 0, 2.92, 2.05, 0.2, 0, 0, 1.1, 0.8, 1.5));
    for (const sx of [-0.55, 0.55]) for (const sz of [-0.95, 0.95]) {
      parts.push(xform(new THREE.CylinderGeometry(0.10, 0.08, 1.5, 5), sx, 0.75, sz, 0, 0, 0, 1, 1, 1));
    }
    parts.push(xform(new THREE.CylinderGeometry(0.06, 0.02, 1.4, 5), 0, 1.9, -1.55, 0.5, 0, 0, 1, 1, 1));
    return mergeGeos(parts);
  }
  const sheep = new THREE.InstancedMesh(sheepGeo(), ctx.materials.sheepMat || new THREE.MeshStandardMaterial({ color: 0xded8c8, roughness: 1 }), 60);
  const horses = new THREE.InstancedMesh(horseGeo(), ctx.materials.horseMat || new THREE.MeshStandardMaterial({ color: 0x3b2a1d, roughness: 1 }), 14);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  let si = 0, hi = 0;
  const clusters = [[95, 1, 76], [145, -1, 62], [330, -1, 74], [470, 1, 70], [560, 1, 65], [700, -1, 82], [820, 1, 95]];
  for (let ci = 0; ci < clusters.length; ci++) {
    const base = S[clusters[ci][0]].clone().addScaledVector(nrm[clusters[ci][0]], clusters[ci][1] * clusters[ci][2]);
    for (let k = 0; k < 10 && si < 60; k++, si++) {
      e.set(0, rnd() * TAU, 0); q.setFromEuler(e);
      const s = rr(0.85, 1.15); sc.set(s, s, s);
      const sx = base.x + rr(-10, 10), sz = base.z + rr(-10, 10);
      p.set(sx, ctx.heightAt ? ctx.heightAt(sx, sz) : 0, sz);
      m.compose(p, q, sc); sheep.setMatrixAt(si, m);
    }
    for (let k = 0; k < 2 && hi < 14; k++, hi++) {
      e.set(0, rnd() * TAU, 0); q.setFromEuler(e);
      const s = rr(0.9, 1.1); sc.set(s, s, s);
      const hx = base.x + rr(-12, 12), hz = base.z + rr(-12, 12);
      p.set(hx, ctx.heightAt ? ctx.heightAt(hx, hz) : 0, hz);
      m.compose(p, q, sc); horses.setMatrixAt(hi, m);
    }
  }
  sheep.count = si; horses.count = hi;
  sheep.castShadow = horses.castShadow = true;
  sheep.instanceMatrix.needsUpdate = horses.instanceMatrix.needsUpdate = true;
  sheep.frustumCulled = horses.frustumCulled = false;
  ctx.scene.add(sheep); ctx.scene.add(horses);
  return { sheep: sheep, horses: horses };
}

function buildFenceAndCart(ctx) {
  const wood = ctx.materials.woodMat;
  const S = ctx.samples, N = ctx.N, nrm = ctx.normals;
  const base = S[470].clone().addScaledVector(nrm[470], 58);
  const group = new THREE.Group();
  group.position.copy(base);
  group.position.y = ctx.heightAt ? ctx.heightAt(base.x, base.z) : 0;
  const cart = new THREE.Group();
  cart.position.set(6, 0, 4);
  const bed = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.22, 1.5), wood); bed.position.y = 1.05; cart.add(bed);
  for (const sx of [-1.3, 1.3]) for (const sz of [-3.2, -2.2]) {
    const wheel = new THREE.Group(); wheel.position.set(sx, 0.78, sz); wheel.rotation.y = Math.PI / 2;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.09, 6, 18), wood); wheel.add(rim);
    for (let i = 0; i < 8; i++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.48, 0.06), wood);
      spoke.rotation.z = i / 8 * TAU; wheel.add(spoke);
    }
    cart.add(wheel);
  }
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 2.7), wood);
  shaft.position.set(-1.2, 0.7, 3.2); cart.add(shaft);
  group.add(cart);
  ctx.scene.add(group);

  /* simple wooden fence near the yurt */
  const postGeo = new THREE.BoxGeometry(0.14, 1.35, 0.14);
  const railGeo = new THREE.BoxGeometry(0.10, 0.10, 3.3);
  const posts = new THREE.InstancedMesh(postGeo, wood, 22);
  const rails = new THREE.InstancedMesh(railGeo, wood, 21);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  for (let i = 0; i < 22; i++) {
    const t = i / 21;
    const x = base.x + Math.sin(t * 2.2) * 20 - 10;
    const z = base.z + Math.cos(t * 1.7) * 17 - 4;
    e.set(0, Math.sin(t * 2.2), 0); q.setFromEuler(e);
    const ph = ctx.heightAt ? ctx.heightAt(x, z) : 0;
    p.set(x, ph + 0.67, z); m.compose(p, q, sc); posts.setMatrixAt(i, m);
    if (i < 21) {
      const t2 = (i + 1) / 21;
      const x2 = base.x + Math.sin(t2 * 2.2) * 20 - 10;
      const z2 = base.z + Math.cos(t2 * 1.7) * 17 - 4;
      const cx = (x + x2) / 2, cz = (z + z2) / 2;
      const yaw = Math.atan2(x2 - x, z2 - z);
      e.set(0, yaw, 0); q.setFromEuler(e);
      const rh = ctx.heightAt ? ctx.heightAt(cx, cz) : 0;
      p.set(cx, rh + 1.0, cz); m.compose(p, q, sc); rails.setMatrixAt(i, m);
    }
  }
  posts.castShadow = rails.castShadow = true;
  posts.instanceMatrix.needsUpdate = rails.instanceMatrix.needsUpdate = true;
  ctx.scene.add(posts); ctx.scene.add(rails);
  return { cart: cart, fence: group };
}

function buildStartGate(ctx) {
  const idx = 0;
  const p = ctx.samples[idx], tan = ctx.tangents[idx], nrm = ctx.normals[idx];
  const g = new THREE.Group();
  g.position.copy(p); g.position.y = p.y + 0.015;
  g.rotation.y = Math.atan2(tan.x, tan.z);
  const wood = ctx.materials.woodMat;
  const cloth = new THREE.MeshStandardMaterial({ color: 0x9b2f22, roughness: 0.92, side: THREE.DoubleSide });
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.20, 5.2, 7), wood);
    post.position.set(side * (ctx.ROAD_W + 2.7), 2.6, 0);
    post.castShadow = true; g.add(post);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry((ctx.ROAD_W + 3.2) * 2, 0.28, 0.28), wood);
  beam.position.y = 5.1; beam.castShadow = true; g.add(beam);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.8), cloth);
  flag.position.set(0, 4.55, 0.02); g.add(flag);
  ctx.scene.add(g);
  return g;
}

/* ---------------- grass ---------------- */
function makeGrassGeometryFromData(data, variant) {
  const v = data.variants[variant];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v.positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(v.normals, 3));
  const uv = v.uvs;
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(v.indices);
  const h = new Float32Array(uv.length / 2);
  for (let i = 0; i < h.length; i++) h[i] = uv[i * 2 + 1];
  g.setAttribute('aH', new THREE.BufferAttribute(h, 1));
  return g;
}
function makeCardGeometry() {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI / 3;
    const cx = Math.cos(a) * 0.52, cz = Math.sin(a) * 0.52;
    const sx = Math.cos(a + Math.PI / 2), sz = Math.sin(a + Math.PI / 2);
    const base = pos.length / 3;
    pos.push(cx - sx * 0.52, 0, cz - sz * 0.52, cx + sx * 0.52, 0, cz + sz * 0.52,
             cx + sx * 0.52, 1.15, cz + sz * 0.52, cx - sx * 0.52, 1.15, cz - sz * 0.52);
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const h = new Float32Array(uv.length / 2);
  for (let i = 0; i < h.length; i++) h[i] = uv[i * 2 + 1];
  g.setAttribute('aH', new THREE.BufferAttribute(h, 1));
  g.computeVertexNormals();
  return g;
}

function makeGrassMaterial(ctx, card) {
  const mat = new THREE.MeshStandardMaterial({
    color: card ? 0xe0d0a0 : 0xc2b47c,
    map: card ? ctx.assets.textures.grassCard : null,
    alphaTest: card ? 0.36 : 0,
    transparent: false,
    side: THREE.DoubleSide,
    roughness: 0.92,
    metalness: 0.0,
    dithering: true
  });
  mat.onBeforeCompile = function (shader) {
    shader.uniforms.uTime = { value: 0 };
    shader.uniforms.uWindDir = { value: new THREE.Vector2(0.92, 0.39) };
    shader.uniforms.uWindStrength = { value: 0.42 };
    shader.vertexShader = shader.vertexShader.replace('#include <common>',
      '#include <common>\nattribute float aH;\nattribute float aPhase;\nattribute vec3 aTint;\nuniform float uTime;\nuniform vec2 uWindDir;\nuniform float uWindStrength;\nvarying vec3 vTint;\nvarying float vH;');
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n' +
      'float wH = clamp(aH, 0.0, 1.0);\n' +
      'vH = wH;\n' +
      'vTint = aTint;\n' +
      'float w1 = sin(uTime * 1.35 + aPhase * 6.283 + position.x * 0.7 + position.z * 0.4);\n' +
      'float w2 = sin(uTime * 2.07 + aPhase * 3.1 + position.y * 1.8);\n' +
      'float wAmt = (0.55 + w1 * 0.55 + w2 * 0.22) * uWindStrength * wH * wH;\n' +
      'transformed.x += uWindDir.x * wAmt;\n' +
      'transformed.z += uWindDir.y * wAmt;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>',
      '#include <common>\nvarying vec3 vTint;\nvarying float vH;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>',
      '#include <color_fragment>\ndiffuseColor.rgb *= vTint * mix(0.52, 1.16, vH);');
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.045, 0.06, 0.012) * vH * vH * 0.35;');
    mat.userData.shader = shader;
    ctx.grassShaders.push(shader);
  };
  return mat;
}

function buildGrass(ctx) {
  const S = ctx.samples, N = ctx.N, nrm = ctx.normals, tan = ctx.tangents;
  const data = ctx.assets.grass;
  if (!data) return null;
  const bladeMat = makeGrassMaterial(ctx, false);
  const cardMat = makeGrassMaterial(ctx, true);
  const variants = [];
  const counts = [12000, 11500, 11000];
  for (let v = 0; v < 3; v++) {
    const geo = makeGrassGeometryFromData(data, v);
    const mesh = new THREE.InstancedMesh(geo, bladeMat, counts[v]);
    variants.push(mesh);
  }
  const midGeo = makeCardGeometry();
  const mid = new THREE.InstancedMesh(midGeo, cardMat, 22000);
  const far = new THREE.InstancedMesh(midGeo.clone(), cardMat, 26000);
  const all = variants.concat([mid, far]);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  const phase = new Float32Array(1), tint = new Float32Array(3);
  let vi = 0;
  for (let mi = 0; mi < all.length; mi++) {
    const mesh = all[mi];
    const count = mesh.count;
    const ph = new Float32Array(count), ti = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const idx = (rnd() * N) | 0;
      const side = rnd() < 0.5 ? -1 : 1;
      let off, scaleBase;
      if (mi < 3) { off = side * rr(6.5, 33); scaleBase = rr(0.85, 1.12); }
      else if (mi === 3) { off = side * rr(26, 66); scaleBase = rr(0.78, 1.15); }
      else { off = side * rr(55, 125); scaleBase = rr(0.95, 1.7); }
      const pos = S[idx].clone().addScaledVector(nrm[idx], off);
      pos.x += rr(-2.5, 2.5); pos.z += rr(-2.5, 2.5);
      e.set(0, rnd() * TAU, 0); q.setFromEuler(e);
      const scx = scaleBase * rr(0.86, 1.10);
      sc.set(scx, scx * rr(0.80, 1.08), scx);
      p.set(pos.x, ctx.heightAt ? ctx.heightAt(pos.x, pos.z) : 0, pos.z); m.compose(p, q, sc);
      mesh.setMatrixAt(i, m);
      ph[i] = rnd() * TAU;
      const c = rnd();
      if (c < 0.36) { ti[i * 3] = 0.55; ti[i * 3 + 1] = 0.50; ti[i * 3 + 2] = 0.23; }
      else if (c < 0.72) { ti[i * 3] = 0.78; ti[i * 3 + 1] = 0.65; ti[i * 3 + 2] = 0.32; }
      else if (c < 0.9) { ti[i * 3] = 0.44; ti[i * 3 + 1] = 0.48; ti[i * 3 + 2] = 0.20; }
      else { ti[i * 3] = 0.88; ti[i * 3 + 1] = 0.70; ti[i * 3 + 2] = 0.36; }
    }
    mesh.geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(ph, 1));
    mesh.geometry.setAttribute('aTint', new THREE.InstancedBufferAttribute(ti, 3));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.userData.baseCount = count;
    ctx.scene.add(mesh);
    if (mi < 3) vi += count;
  }
  return { meshes: all, bladeMat: bladeMat, cardMat: cardMat, totalBlades: vi };
}

/* ---------------- distant tree line (always around the car) ---------------- */
function buildTreeLine(ctx) {
  const tex = ctx.assets.textures.foliageAtlas;
  if (!tex) return null;
  const geos = [];
  for (let i = 0; i < 3; i++) {
    geos.push(xform(new THREE.PlaneGeometry(14, 18), 0, 9, 0, 0, i * Math.PI / 3, 0, 1, 1, 1));
  }
  const geo = mergeGeos(geos);
  const mat = ctx.materials.foliageMat ? ctx.materials.foliageMat.clone() : new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide, alphaTest: 0.4 });
  mat.map = tex;
  mat.alphaTest = 0.42;
  mat.side = THREE.DoubleSide;
  mat.transparent = false;
  mat.depthWrite = true;
  mat.fog = true;
  mat.vertexColors = false;
  mat.color.setHex(0xffffff);
  const count = 240;
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const radius = rr(500, 950);
    const a = rnd() * TAU;
    const s = rr(0.65, 1.35);
    e.set(0, rnd() * TAU, 0); q.setFromEuler(e);
    sc.set(s * rr(0.9, 1.2), s * rr(0.85, 1.25), s * rr(0.9, 1.2));
    const tx = Math.cos(a) * radius, tz = Math.sin(a) * radius;
    p.set(tx, ctx.heightAt ? ctx.heightAt(tx, tz) : 0, tz);
    m.compose(p, q, sc);
    mesh.setMatrixAt(i, m);
    col.setHSL(0.18 + rr(-0.04, 0.04), 0.22 + rr(0, 0.10), 0.20 + rr(0, 0.10));
    mesh.setColorAt(i, col);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  const group = new THREE.Group();
  group.add(mesh);
  ctx.scene.add(group);
  return { group: group, mesh: mesh };
}

/* ---------------- cloud shadows / haze ---------------- */
function buildCloudShadow(ctx) {
  const tex = ctx.assets.textures.cloudShadow;
  if (!tex) return null;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4.8, 4.8);
  const mat = new THREE.MeshBasicMaterial({
    color: 0x0a0c06, transparent: true, opacity: 0.20,
    alphaMap: tex, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.NormalBlending
  });
  const geo = new THREE.PlaneGeometry(6000, 6000);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.07;
  mesh.renderOrder = 2;
  mesh.userData.tile = 1250;
  ctx.scene.add(mesh);
  return mesh;
}

/* ---------------- main build ---------------- */
E.build = function (ctx) {
  const scene = ctx.scene;
  E.ctx = ctx;
  E.grassShaders = [];
  E.daySunDir = new THREE.Vector3(-0.303, 0.287, -0.908).normalize();
  E.nightSunDir = new THREE.Vector3(-0.42, 0.50, 0.55).normalize();
  E.sunDir = E.daySunDir.clone();
  E.time = 0;
  E.night = 0;
  E.quality = 2;
  E.perfLevel = 0;
  E.density = 1;

  E.sky = buildSky(ctx);
  ctx.grassShaders = E.grassShaders;
  E.ground = buildGround(ctx);
  E.terrain = buildTerrain(ctx);
  E.heightAt = E.terrain.heightAt;
  ctx.heightAt = E.heightAt;
  E.hills = buildHills(ctx);
  E.river = buildRiver(ctx);
  E.trees = buildTrees(ctx);
  E.treeLine = buildTreeLine(ctx);
  E.yurts = buildYurts(ctx);
  E.animals = buildAnimals(ctx);
  E.props = buildFenceAndCart(ctx);
  E.gate = buildStartGate(ctx);
  E.grass = buildGrass(ctx);
  /* Cloud shadows are applied by the ground material macro; no flat
     shadow plane (it would be buried under the heightfield). */
  E.cloudShadow = null;
  E.fogDay = new THREE.Color(0xc9ac82);
  E.fogNight = new THREE.Color(0x0a1220);
  E.tmpFog = new THREE.Color();
  E.skyRotationY = -Math.PI * 0.5;

  E.setQuality = function (qIdx) {
    E.quality = qIdx;
    E.applyDensity();
  };
  E.setPerfLevel = function (level) {
    E.perfLevel = level;
    E.applyDensity();
  };
  E.applyDensity = function () {
    if (!E.grass) return;
    const qf = E.quality === 2 ? 1.0 : E.quality === 1 ? 0.70 : 0.45;
    const pf = E.perfLevel >= 8 ? 0.40 : E.perfLevel >= 7 ? 0.55 : E.perfLevel >= 6 ? 0.70 : E.perfLevel >= 5 ? 0.85 : 1.0;
    E.density = qf * pf;
    for (let i = 0; i < E.grass.meshes.length; i++) {
      const mesh = E.grass.meshes[i];
      mesh.count = Math.max(0, Math.floor(mesh.userData.baseCount * E.density));
    }
    if (E.grass.bladeMat.userData.shader) E.grass.bladeMat.userData.shader.uniforms.uWindStrength.value = 0.20 + 0.26 * E.density;
    if (E.grass.cardMat.userData.shader) E.grass.cardMat.userData.shader.uniforms.uWindStrength.value = 0.20 + 0.26 * E.density;
  };

  E.update = function (dt, state) {
    E.time += dt;
    E.night = state.night || 0;
    const carPos = state.carPos;
    E.sunDir.copy(E.daySunDir).lerp(E.nightSunDir, E.night).normalize();
    if (E.sky) {
      E.sky.nightMesh.position.set(carPos.x, 0, carPos.z);
      E.sky.uniforms.uTime.value = E.time;
      E.sky.uniforms.uSunDir.value.copy(E.sunDir);
      E.sky.uniforms.uNight.value = 1.0;
      E.sky.uniforms.uOpacity.value = E.night;
      if (E.sky.dayMesh) {
        E.sky.dayMesh.position.set(carPos.x, 0, carPos.z);
        E.sky.dayMesh.material.uniforms.uOpacity.value = 1.0 - E.night;
      }
      if (E.sky.cloudMesh) {
        E.sky.cloudMesh.position.set(carPos.x, 0, carPos.z);
        const cu = E.sky.cloudMesh.material.uniforms;
        cu.uTime.value = E.time;
        cu.uOpacity.value = 0.16 * (1.0 - E.night * 0.8);
      }
    }
    if (E.hills) E.hills.position.set(carPos.x, 0, carPos.z);
    /* Ground is now a huge static plane; its UVs must stay world-fixed.
       Do NOT scroll them with the car (the old moving-plane version did). */
    if (E.ctx.materials.groundMat && E.ctx.materials.groundMat.userData.shader) {
      E.ctx.materials.groundMat.userData.shader.uniforms.uMacroTime.value = E.time;
    }
    if (E.river && E.river.mat && E.river.mat.normalMap) {
      E.river.mat.normalMap.offset.y = (E.time * 0.012) % 1;
      E.river.mat.normalMap.offset.x = Math.sin(E.time * 0.02) * 0.02;
    }
    for (let i = 0; i < E.grassShaders.length; i++) {
      const sh = E.grassShaders[i];
      if (sh && sh.uniforms) {
        sh.uniforms.uTime.value = E.time;
        if (sh.uniforms.uWindStrength) sh.uniforms.uWindStrength.value = 0.20 + 0.26 * E.density;
      }
    }
    if (scene.fog) {
      scene.fog.color.copy(E.fogDay).lerp(E.fogNight, E.night);
      if (scene.background) scene.background.copy(scene.fog.color);
    }
    if (E.ctx.userData && E.ctx.userData.yurtGlow) {
      E.ctx.userData.yurtGlow.emissiveIntensity = 0.15 + E.night * 1.5;
    }
    if (E.ctx.materials && E.ctx.materials.applyNight) E.ctx.materials.applyNight(E.night, scene);
  };

  E.setQuality(2);
  E.applyDensity();
  E.ready = true;
  return E;
};

OR.Env = E;
})();
