/* ============================================================
   OpenRoad GT · 自由驾驶 —— 单文件网页赛车游戏
   第三人称可旋转视角 · 自由赛道驾驶（GTA 风格）
   ============================================================ */
(async function () {
'use strict';

// ---------- 基础工具 ----------
const rand = function (a, b) { return a + Math.random() * (b - a); };
const clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
const lerp = function (a, b, t) { return a + (b - a) * t; };
const $ = function (id) { return document.getElementById(id); };
const TAU = Math.PI * 2;
const PLATFORM = (window.__OR_PLATFORM__ === 'mobile' || window.__OR_PLATFORM__ === 'desktop') ? window.__OR_PLATFORM__ : '';

const PERF_DEBUG = /[?&]perf=1/.test(location.search);
const NOROTATE_DEBUG = /[?&]norotate=1/.test(location.search);
if (location.protocol === 'file:' && !window.__OR_EMBEDDED__) {
  const le = $('load');
  if (le) le.innerHTML = '请用本地 HTTP 服务器打开：<br><code>python3 -m http.server 8000</code>';
  return;
}
if (PERF_DEBUG) {
  window.addEventListener('error', function (e) {
    let d = document.getElementById('runtimeError');
    if (!d) {
      d = document.createElement('div');
      d.id = 'runtimeError';
      d.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:10000;max-width:70vw;background:rgba(80,0,0,.9);color:#fff;font:11px/1.4 monospace;padding:6px 8px;border-radius:5px;white-space:pre-wrap;';
      document.body.appendChild(d);
    }
    d.textContent = 'ERROR: ' + (e.message || e.error || 'unknown');
  });
  window.addEventListener('unhandledrejection', function (e) {
    let d = document.getElementById('runtimeError');
    if (!d) {
      d = document.createElement('div');
      d.id = 'runtimeError';
      d.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:10000;max-width:70vw;background:rgba(80,0,0,.9);color:#fff;font:11px/1.4 monospace;padding:6px 8px;border-radius:5px;white-space:pre-wrap;';
      document.body.appendChild(d);
    }
    d.textContent = 'PROMISE: ' + (e.reason && (e.reason.stack || e.reason.message) || e.reason);
  });
  const _consoleErr = console.error.bind(console);
  console.error = function () {
    try {
      const d = document.getElementById('runtimeError') || (function () {
        const n = document.createElement('div'); n.id = 'runtimeError';
        n.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:10000;max-width:70vw;background:rgba(80,0,0,.9);color:#fff;font:11px/1.4 monospace;padding:6px 8px;border-radius:5px;white-space:pre-wrap;';
        document.body.appendChild(n); return n;
      })();
      let msg = '';
      for (let i = 0; i < arguments.length; i++) {
        const a = arguments[i];
        msg += (a && a.stack ? a.stack : String(a)) + ' ';
      }
      d.textContent = 'CONSOLE: ' + msg.slice(0, 900);
    } catch (e) {}
    _consoleErr.apply(console, arguments);
  };
}

if (!window.THREE) { $('load').innerHTML = '加载 3D 引擎失败：请联网后刷新重试'; return; }

// ---------- 渲染器 ----------
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: false, powerPreference: 'high-performance' });
} catch (e) { $('load').innerHTML = '浏览器不支持 WebGL，无法运行游戏'; return; }
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xd9bf98);
scene.fog = new THREE.Fog(0xd9bf98, 180, 2200);
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 6000);

// ---------- 光照 ----------
const sun = new THREE.DirectionalLight(0xffd9a8, 2.60);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -95; sun.shadow.camera.right = 95;
sun.shadow.camera.top = 95; sun.shadow.camera.bottom = -95;
sun.shadow.camera.near = 1; sun.shadow.camera.far = 450;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.035;
scene.add(sun); scene.add(sun.target);
const hemi = new THREE.HemisphereLight(0xbcd6ff, 0x6a6838, 0.40); scene.add(hemi);
const amb = new THREE.AmbientLight(0x26313a, 0.08); scene.add(amb);

// ---------- 后期链 / 材质工厂（r128 本地内联）----------
if (!window.OR || !window.OR.Post || !window.OR.Materials || !window.OR.Assets || !window.OR.Env) {
  $('load').innerHTML = '后期/材质/资产/环境模块加载失败，请检查 js/ 目录。';
  return;
}
const post = window.OR.Post.create(renderer, scene, camera);
let assets;
try {
  assets = await window.OR.Assets.load(renderer);
} catch (e) {
  console.error('[Assets] load failed', e);
  $('load').innerHTML = '草原资产加载失败：' + (e && e.message || e);
  return;
}
const le0 = $('load'); if (le0) le0.textContent = '正在生成草原环境…';
const M = window.OR.Materials.init(renderer, scene, assets);
const sunSpriteTex = assets.textures.sunGlow;
const smokeTex = assets.textures.smoke;
const dustTex = assets.textures.dust;
let perf = null;

// ---------- 程序化纹理 ----------
function makeCanvas(w, h, fn) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  fn(c.getContext('2d'), w, h);
  return c;
}
function canvasTex(c, rx, ry, srgb) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
  if (rx) t.repeat.set(rx, ry || rx);
  if (srgb) t.encoding = THREE.sRGBEncoding;
  t.anisotropy = 8;
  return t;
}
function noiseDots(x, n, colors) {
  for (let i = 0; i < n; i++) {
    x.fillStyle = colors[(Math.random() * colors.length) | 0];
    x.fillRect(Math.random() * x.canvas.width, Math.random() * x.canvas.height, 1 + Math.random() * 1.6, 1 + Math.random() * 1.6);
  }
}

// 旧环境纹理已迁移到 assets/；仅保留 canvasTex/makeCanvas 供车灯与 fallback 使用。

// 天空、云、太阳、地面、丘陵、树、河流、蒙古包与草由 js/env.js 构建。

// ---------- 赛道 ----------
const ROAD_W = 4.6;
const cps = [
  [0, -40], [0, -110], [15, -160], [60, -185], [110, -170], [150, -120],
  [160, -55], [135, 0], [150, 55], [110, 95], [55, 105], [5, 140],
  [-45, 140], [-95, 105], [-125, 60], [-105, 5], [-135, -40], [-95, -85],
  [-25, -95], [-15, -40]
];
const curve = new THREE.CatmullRomCurve3(
  cps.map(function (p) { return new THREE.Vector3(p[0], 0, p[1]); }),
  true, 'catmullrom', 0.5
);
const N = 900;
const samples = curve.getSpacedPoints(N).slice(0, N);
/* 真实感地形：赛道有轻微连续起伏，起点/终点闭合。 */
for (let i = 0; i < N; i++) {
  const t = i / N;
  samples[i].y = 2.15
    + 1.35 * Math.sin(t * Math.PI * 4 + 0.70)
    + 0.78 * Math.sin(t * Math.PI * 6 + 2.10)
    + 0.28 * Math.sin(t * Math.PI * 10 + 1.10);
}
const cum = new Float64Array(N);
let totalLen = 0;
for (let i = 0; i < N; i++) {
  if (i > 0) totalLen += samples[i].distanceTo(samples[i - 1]);
  cum[i] = totalLen;
}
const tan = [];
const nrm = [];
for (let i = 0; i < N; i++) {
  const p0 = samples[(i - 1 + N) % N], p1 = samples[(i + 1) % N];
  const t = p1.clone().sub(p0).normalize();
  tan.push(t);
  nrm.push(new THREE.Vector3(t.z, 0, -t.x));
}

function buildRibbon(o1, o2, y, tileMeters, material) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    const l1 = samples[i].clone().addScaledVector(nrm[i], o1);
    const r1 = samples[i].clone().addScaledVector(nrm[i], o2);
    const l2 = samples[j].clone().addScaledVector(nrm[j], o1);
    const r2 = samples[j].clone().addScaledVector(nrm[j], o2);
    const y1 = samples[i].y + y, y2 = samples[j].y + y;
    const base = idx.length / 3;
    pos.push(l1.x, y1, l1.z, r1.x, y1, r1.z, r2.x, y2, r2.z, l2.x, y2, l2.z);
    uv.push(0, cum[i] / tileMeters, 1, cum[i] / tileMeters, 1, cum[j] / tileMeters, 0, cum[j] / tileMeters);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, material || new THREE.MeshStandardMaterial({ color: 0x5a4b37, roughness: 1, metalness: 0 }));
  mesh.receiveShadow = true;
  return mesh;
}

/* 草原压实土路：保留原 ribbon/曲线/圈速逻辑，仅替换材质与两侧渐隐。 */
const roadMat = M.roadMat || new THREE.MeshStandardMaterial({ color: 0x5a4b37, roughness: 1, metalness: 0 });
const road = buildRibbon(-ROAD_W, ROAD_W, 0.015, 8, roadMat);
road.renderOrder = 0;
scene.add(road);
if (M.roadShoulderL && M.roadShoulderR) {
  const shL = buildRibbon(ROAD_W, ROAD_W + 2.8, 0.020, 8, M.roadShoulderL);
  const shR = buildRibbon(-ROAD_W - 2.8, -ROAD_W, 0.020, 8, M.roadShoulderR);
  shL.renderOrder = 1; shR.renderOrder = 1;
  scene.add(shL); scene.add(shR);
}

/* 自由驾驶：没有防撞墙。相机遮挡碰撞可后续接入。 */
const walls = [];

/* 呼伦贝尔草原环境（天空/丘陵/河流/树/蒙古包/羊马/草/云影） */
const env = window.OR.Env.build({
  scene: scene,
  renderer: renderer,
  camera: camera,
  assets: assets,
  materials: M,
  samples: samples,
  tangents: tan,
  normals: nrm,
  N: N,
  ROAD_W: ROAD_W,
  totalLen: totalLen
});

// ---------- 车辆 ----------
const car = new THREE.Group();
scene.add(car);
const bodyGroup = new THREE.Group();
car.add(bodyGroup);

/* 柔和接触阴影：跟随车身，弥补实时阴影在草地上的不足 */
const contactShadow = (function () {
  const geo = new THREE.PlaneGeometry(5.6, 2.8);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: assets.textures.contactShadow, transparent: true, opacity: 0.62,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    color: 0xffffff
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0.045;
  mesh.renderOrder = 3;
  scene.add(mesh);
  return mesh;
})();

const paintColors = ['#c0392b', '#1f5fa8', '#111318', '#e8e8ea', '#e07b1f', '#5b2c8f', '#2e7d32', '#d4a017'];
let paintIdx = 0;
// 材质工厂见 js/materials.js（R1 由程序化 PMREM 供反射）
const paintMat = M.paintMat;
const darkMat = M.darkMat;
const carbonMat = M.carbonMat;
const glassMat = M.glassMat;
const chromeMat = M.chromeMat;
const tireMat = M.tireMat;
const rimMat = M.rimMat;
const brakeMat = M.brakeMat;
const caliperMat = M.caliperMat;
const headMat = M.headMat;
const tailMat = M.tailMat;
const plateMat = M.plateMat;
try {
  const pq = new URLSearchParams(location.search);
  if (pq.has('paint')) {
    paintIdx = Math.max(0, Math.min(paintColors.length - 1, parseInt(pq.get('paint'), 10) || 0));
    paintMat.color.set(paintColors[paintIdx]).convertSRGBToLinear();
  }
} catch (e) {}

function makePrism(bw, tw, bl, tl, y0, y1) {
  const bhw = bw / 2, bhl = bl / 2, thw = tw / 2, thl = tl / 2;
  const B = [[-bhw, y0, -bhl], [bhw, y0, -bhl], [bhw, y0, bhl], [-bhw, y0, bhl]];
  const T = [[-thw, y1, -thl], [thw, y1, -thl], [thw, y1, thl], [-thw, y1, thl]];
  const pos = [], nor = [], uv = [];
  function face(a, b, c, d, nx, ny, nz) {
    const v = [a, b, c, a, c, d];
    for (let i = 0; i < v.length; i++) {
      pos.push(v[i][0], v[i][1], v[i][2]);
      nor.push(nx, ny, nz);
      uv.push(0, 0);
    }
  }
  face(T[0], T[1], T[2], T[3], 0, 1, 0);
  face(B[3], B[2], B[1], B[0], 0, -1, 0);
  face(B[3], B[2], T[2], T[3], 0, 0, 1);
  face(B[1], B[0], T[0], T[1], 0, 0, -1);
  face(B[0], B[3], T[3], T[0], -1, 0, 0);
  face(B[2], B[1], T[1], T[2], 1, 0, 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}
function part(geo, mat, x, y, z, parent, shadow) {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  if (shadow !== false) mesh.castShadow = true;
  (parent || bodyGroup).add(mesh);
  return mesh;
}

// ---- 车身：低趴宽体 GT ----
part(new THREE.BoxGeometry(1.82, 0.16, 4.18), darkMat, 0, 0.30, -0.02, bodyGroup, false); // 底盘
part(makePrism(1.96, 1.86, 4.32, 4.12, 0.42, 0.90), paintMat, 0, 0, 0);        // 主车身
part(makePrism(1.92, 1.74, 1.16, 0.88, 0.48, 0.88), paintMat, 0, 0, 1.92);     // 前翼子板/机盖
part(makePrism(1.84, 1.60, 0.50, 0.34, 0.42, 0.82), paintMat, 0, 0, 2.28);     // 车头
part(makePrism(1.98, 1.80, 1.26, 1.02, 0.48, 0.93), paintMat, 0, 0, -1.90);    // 后翼子板/宽体

// 座舱 / 玻璃
part(makePrism(1.58, 1.16, 2.10, 1.44, 0.90, 1.33), glassMat, 0, 0, -0.12);
part(makePrism(1.54, 1.16, 0.50, 0.28, 0.90, 1.30), glassMat, 0, 0, 0.88);
part(makePrism(1.50, 1.12, 0.52, 0.28, 0.90, 1.28), glassMat, 0, 0, -1.12);
part(new THREE.BoxGeometry(1.16, 0.045, 1.42), carbonMat, 0, 1.345, -0.12);    // 碳纤维车顶
part(new THREE.BoxGeometry(0.06, 0.36, 0.07), darkMat, 0.70, 1.12, 0.62);     // A 柱
part(new THREE.BoxGeometry(0.06, 0.36, 0.07), darkMat, -0.70, 1.12, 0.62);
part(new THREE.BoxGeometry(0.05, 0.30, 0.06), darkMat, 0.685, 1.11, -0.15);   // B 柱
part(new THREE.BoxGeometry(0.05, 0.30, 0.06), darkMat, -0.685, 1.11, -0.15);
part(new THREE.BoxGeometry(0.06, 0.34, 0.08), darkMat, 0.68, 1.12, -0.82);    // C 柱
part(new THREE.BoxGeometry(0.06, 0.34, 0.08), darkMat, -0.68, 1.12, -0.82);
part(new THREE.BoxGeometry(0.02, 0.02, 2.00), chromeMat, 0.925, 0.905, -0.10); // 窗线饰条
part(new THREE.BoxGeometry(0.02, 0.02, 2.00), chromeMat, -0.925, 0.905, -0.10);

// 机盖散热口 / 侧进气 / 门把手
part(new THREE.BoxGeometry(0.40, 0.02, 0.26), carbonMat, 0.44, 0.885, 1.62);
part(new THREE.BoxGeometry(0.40, 0.02, 0.26), carbonMat, -0.44, 0.885, 1.62);

// 后引擎盖 / 散热格栅
part(new THREE.BoxGeometry(1.15, 0.02, 0.62), carbonMat, 0, 0.945, -1.62);
for (const lz of [-1.46, -1.56, -1.66, -1.76]) {
  part(new THREE.BoxGeometry(0.95, 0.015, 0.03), darkMat, 0, 0.958, lz);
}
part(new THREE.BoxGeometry(0.03, 0.20, 0.50), carbonMat, 0.975, 0.68, -0.95);
part(new THREE.BoxGeometry(0.03, 0.20, 0.50), carbonMat, -0.975, 0.68, -0.95);
part(new THREE.BoxGeometry(0.025, 0.03, 0.16), chromeMat, 0.955, 0.84, 0.35);
part(new THREE.BoxGeometry(0.025, 0.03, 0.16), chromeMat, -0.955, 0.84, 0.35);

// 侧裙
part(new THREE.BoxGeometry(0.08, 0.16, 2.70), carbonMat, 0.975, 0.37, -0.05);
part(new THREE.BoxGeometry(0.08, 0.16, 2.70), carbonMat, -0.975, 0.37, -0.05);

// 前唇 / 中网 / 侧进气
part(new THREE.BoxGeometry(2.02, 0.055, 0.50), carbonMat, 0, 0.28, 2.40);
part(new THREE.BoxGeometry(1.00, 0.16, 0.06), carbonMat, 0, 0.50, 2.535);
part(new THREE.BoxGeometry(0.32, 0.12, 0.05), darkMat, 0.70, 0.47, 2.535);
part(new THREE.BoxGeometry(0.32, 0.12, 0.05), darkMat, -0.70, 0.47, 2.535);

// LED 大灯
for (const s of [1, -1]) {
  part(new THREE.BoxGeometry(0.50, 0.045, 0.05), headMat, s * 0.48, 0.77, 2.535);   // 日行灯带
  part(new THREE.BoxGeometry(0.20, 0.10, 0.05), chromeMat, s * 0.62, 0.66, 2.535);  // 透镜罩
  part(new THREE.BoxGeometry(0.14, 0.055, 0.02), headMat, s * 0.62, 0.66, 2.562);   // 透镜
}

// 尾灯 / 后包围 / 扩散器 / 排气
part(new THREE.BoxGeometry(1.55, 0.30, 0.03), darkMat, 0, 0.78, -2.52);
part(new THREE.BoxGeometry(1.60, 0.045, 0.05), tailMat, 0, 0.86, -2.545);      // 贯穿式尾灯
part(new THREE.BoxGeometry(0.05, 0.22, 0.05), tailMat, 0.76, 0.80, -2.545);
part(new THREE.BoxGeometry(0.05, 0.22, 0.05), tailMat, -0.76, 0.80, -2.545);
part(new THREE.BoxGeometry(1.86, 0.14, 0.40), carbonMat, 0, 0.31, -2.36);      // 扩散器
for (const fx of [-0.63, -0.21, 0.21, 0.63]) {
  part(new THREE.BoxGeometry(0.04, 0.16, 0.34), darkMat, fx, 0.30, -2.42);
}
const exhGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.16, 12);
exhGeo.rotateX(Math.PI / 2);
for (const ex of [-0.52, -0.30, 0.30, 0.52]) {
  part(exhGeo, chromeMat, ex, 0.43, -2.54);
}
part(new THREE.BoxGeometry(0.44, 0.12, 0.02), plateMat, 0, 0.55, -2.555);      // 车牌

// 尾翼
part(new THREE.BoxGeometry(0.05, 0.36, 0.14), darkMat, 0.58, 1.09, -2.14);
part(new THREE.BoxGeometry(0.05, 0.36, 0.14), darkMat, -0.58, 1.09, -2.14);
const wing = part(new THREE.BoxGeometry(1.72, 0.055, 0.38), carbonMat, 0, 1.27, -2.18);
wing.rotation.x = 0.10;
part(new THREE.BoxGeometry(0.045, 0.24, 0.44), carbonMat, 0.86, 1.26, -2.18);
part(new THREE.BoxGeometry(0.045, 0.24, 0.44), carbonMat, -0.86, 1.26, -2.18);

// 后视镜
part(new THREE.BoxGeometry(0.08, 0.045, 0.14), darkMat, 0.95, 1.06, 0.50);
part(new THREE.BoxGeometry(0.08, 0.045, 0.14), darkMat, -0.95, 1.06, 0.50);
part(new THREE.BoxGeometry(0.18, 0.08, 0.10), paintMat, 1.03, 1.09, 0.50);
part(new THREE.BoxGeometry(0.18, 0.08, 0.10), paintMat, -1.03, 1.09, 0.50);

// 宽体轮眉
// 轮眉只保留上沿细边，弧度 120°，避免下半圈悬空
const archGeo = new THREE.TorusGeometry(0.44, 0.045, 7, 20, Math.PI * 2 / 3);
archGeo.rotateZ(Math.PI / 6);
[[0.965, 1.42], [-0.965, 1.42], [0.965, -1.50], [-0.965, -1.50]].forEach(function (w) {
  const arch = part(archGeo, paintMat, w[0], 0.36, w[1]);
  arch.rotation.y = Math.PI / 2;
});

// 轮胎 / 轮毂 / 刹车
const WHEEL_R = 0.36, WHEEL_W = 0.32;
const tireGeo = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, WHEEL_W, 30);
tireGeo.rotateZ(Math.PI / 2);
const rimGeo = new THREE.CylinderGeometry(0.262, 0.262, 0.02, 26);
rimGeo.rotateZ(Math.PI / 2);
const brakeGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.022, 20);
brakeGeo.rotateZ(Math.PI / 2);
const hubGeo = new THREE.CylinderGeometry(0.046, 0.046, 0.035, 14);
hubGeo.rotateZ(Math.PI / 2);
const lipGeo = new THREE.TorusGeometry(0.258, 0.014, 6, 26);
const caliperGeo = new THREE.BoxGeometry(0.05, 0.17, 0.10);

const wheelSpins = [];
const wheelGroups = [];
[[0.86, 1.42], [-0.86, 1.42], [0.86, -1.50], [-0.86, -1.50]].forEach(function (w) {
  const side = w[0] > 0 ? 1 : -1;
  const grp = new THREE.Group();
  grp.position.set(w[0], WHEEL_R, w[1]);

  const spin = new THREE.Group();
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  spin.add(tire);

  const faceX = side * (WHEEL_W / 2 + 0.002);
  const rimFace = new THREE.Mesh(rimGeo, rimMat);
  rimFace.position.x = faceX;
  spin.add(rimFace);
  const rimBack = new THREE.Mesh(rimGeo, darkMat);
  rimBack.position.x = -faceX;
  spin.add(rimBack);
  const lip = new THREE.Mesh(lipGeo, chromeMat);
  lip.rotation.y = Math.PI / 2;
  lip.position.x = faceX + side * 0.012;
  spin.add(lip);
  const brake = new THREE.Mesh(brakeGeo, brakeMat);
  brake.position.x = side * 0.06;
  spin.add(brake);
  const hub = new THREE.Mesh(hubGeo, chromeMat);
  hub.position.x = faceX + side * 0.02;
  spin.add(hub);

  grp.add(spin);
  // 红色卡钳固定在转向节上，不随轮毂旋转
  const caliper = new THREE.Mesh(caliperGeo, caliperMat);
  caliper.position.set(side * 0.055, 0.10, 0.05);
  grp.add(caliper);

  car.add(grp);
  wheelGroups.push(grp);
  wheelSpins.push(spin);
});

// 车灯（夜晚）
const headlightL = new THREE.SpotLight(0xfff2d8, 0, 70, 0.55, 0.5, 1);
const headlightR = new THREE.SpotLight(0xfff2d8, 0, 70, 0.55, 0.5, 1);
headlightL.position.set(-0.55, 0.85, 2.3);
headlightR.position.set(0.55, 0.85, 2.3);
car.add(headlightL); car.add(headlightR);
car.add(headlightL.target); car.add(headlightR.target);

// 大灯体积光束（夜晚可见）+ 灯罩辉光 + 车底光池
const beamTex = canvasTex(makeCanvas(128, 256, function (x) {
  const g = x.createLinearGradient(0, 256, 0, 0);
  g.addColorStop(0, 'rgba(255,244,214,0)'); g.addColorStop(1, 'rgba(255,242,205,0.55)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 256);
  x.globalCompositeOperation = 'destination-in';
  const h = x.createLinearGradient(0, 0, 128, 0);
  h.addColorStop(0, 'rgba(0,0,0,0)'); h.addColorStop(0.5, 'rgba(0,0,0,1)'); h.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = h; x.fillRect(0, 0, 128, 256);
}), 1, 1, true);
const beamMat = new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
const beamGeo = new THREE.ConeGeometry(3.4, 26, 18, 1, true);
beamGeo.rotateX(-Math.PI / 2);
const beamMeshes = [];
for (const s of [-1, 1]) {
  const b = new THREE.Mesh(beamGeo, beamMat);
  b.position.set(0.55 * s, 0.82, 15.3);
  car.add(b);
  beamMeshes.push(b);
}
const lensGlowL = new THREE.Sprite(new THREE.SpriteMaterial({ map: sunSpriteTex, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true, opacity: 0 }));
lensGlowL.scale.set(1.5, 1.5, 1); lensGlowL.position.set(-0.55, 0.82, 2.5);
const lensGlowR = new THREE.Sprite(new THREE.SpriteMaterial({ map: sunSpriteTex, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true, opacity: 0 }));
lensGlowR.scale.set(1.5, 1.5, 1); lensGlowR.position.set(0.55, 0.82, 2.5);
car.add(lensGlowL); car.add(lensGlowR);

const poolTex = canvasTex(makeCanvas(256, 128, function (x) {
  const g = x.createRadialGradient(128, 64, 8, 128, 64, 128);
  g.addColorStop(0, 'rgba(255,238,200,0.5)'); g.addColorStop(1, 'rgba(255,238,200,0)');
  x.fillStyle = g; x.fillRect(0, 0, 256, 128);
}), 1, 1, true);
const lightPool = new THREE.Sprite(new THREE.SpriteMaterial({ map: poolTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
lightPool.scale.set(16, 5, 1);
scene.add(lightPool);

// ---------- Ferrari 458 GLB（本地素材） ----------
let vehicleReady = false, loadSettled = false;
let carModel = null;
const modelWheels = {};
let modelSteer = null, modelSteerBase = null;
let modelMain = null, modelMainBase = null;
let rearAxleBack = 1.5, rearHalfTrack = 0.85;
let cockpitFwd = 0.2, cockpitSide = 0.36, cockpitHeight = 1.12;

const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);
const _qSpin = new THREE.Quaternion();
const _qSteer = new THREE.Quaternion();
const _qRoll = new THREE.Quaternion();
const _qPitch = new THREE.Quaternion();
const _qWheel = new THREE.Quaternion();

const carGlassMat = M.carGlassMat;
const modelMetalMat = M.modelMetalMat;
const modelCarbonMat = M.modelCarbonMat;

function setVehicleReady(msg) {
  if (loadSettled) return;
  loadSettled = true;
  vehicleReady = true;
  const el = $('load');
  if (el) {
    if (msg) {
      el.innerHTML = '<div style="max-width:720px;text-align:center;line-height:1.9;font-size:15px;padding:0 24px">' + msg + '</div>';
      setTimeout(function () { el.style.opacity = 0; }, 8000);
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 8600);
    } else {
      el.style.opacity = 0;
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 600);
    }
  }
  $('hintBar').classList.add('show');
  setTimeout(function () { $('hintBar').classList.remove('show'); }, 10000);
}

function animateFerrari() {
  if (modelMain && modelMainBase) {
    _qRoll.setFromAxisAngle(AXIS_Z, -bodyRoll);
    _qPitch.setFromAxisAngle(AXIS_X, -bodyPitch);
    modelMain.quaternion.copy(modelMainBase).premultiply(_qPitch).premultiply(_qRoll);
  }
  const visSteer = steerInput * MAX_STEER / (1 + Math.abs(vF) * 0.05);
  _qSteer.setFromAxisAngle(AXIS_Y, visSteer);
  for (const nm in modelWheels) {
    const w = modelWheels[nm];
    _qSpin.setFromAxisAngle(AXIS_X, -(wheelSpin + (w.rear ? burnoutSpin : 0)));
    w.node.quaternion.copy(w.base).multiply(_qSpin);
    if (w.front) w.node.quaternion.premultiply(_qSteer);
  }
  if (modelSteer && modelSteerBase) {
    _qWheel.setFromAxisAngle(AXIS_Z, steerInput * 2.2);
    modelSteer.quaternion.copy(modelSteerBase).multiply(_qWheel);
  }
}

function initFerrariModel(gltf) {
  const root = gltf.scene;
  root.rotation.y = Math.PI; // 模型车头朝 -Z，翻转到游戏约定的 +Z
  root.name = 'ferrari458';

  root.traverse(function (obj) {
    if (!obj.isMesh) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
    const matName = obj.material && obj.material.name;
    if (obj.name === 'body') obj.material = paintMat;
    else if (obj.name === 'glass') obj.material = carGlassMat;
    else if (obj.name === 'lights' || obj.name === 'leds') obj.material = headMat;
    else if (obj.name === 'lights_red') obj.material = tailMat;
    else if (obj.name === 'tire') obj.material = tireMat;
    else if (obj.name === 'wheel' || obj.name.indexOf('rim_') === 0) obj.material = modelMetalMat;
    else if (matName === 'Tires') obj.material = tireMat;
    else if (matName === 'metal_gray') obj.material = modelMetalMat;
    else if (matName === 'metal_chrome') obj.material = chromeMat;
    else if (matName === 'Carbon_Fiber') obj.material = modelCarbonMat;
    else if (matName === 'Glass_Gray') obj.material = carGlassMat;
    else if (matName === 'Body_Color') obj.material = paintMat;
    else if (matName === 'Carpet') {
      obj.material = obj.material.clone();
      obj.material.color.setHex(0x26272a);
      obj.material.roughness = 1;
    }
  });

  ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'].forEach(function (nm) {
    const node = root.getObjectByName(nm);
    if (node) modelWheels[nm] = {
      node: node,
      base: node.quaternion.clone(),
      front: nm === 'wheel_fl' || nm === 'wheel_fr',
      rear: nm === 'wheel_rl' || nm === 'wheel_rr'
    };
  });
  modelSteer = root.getObjectByName('steering_wheel');
  if (modelSteer) modelSteerBase = modelSteer.quaternion.clone();
  modelMain = root.getObjectByName('main');
  if (modelMain) modelMainBase = modelMain.quaternion.clone();

  car.add(root);
  car.updateMatrixWorld(true);

  // 落地并在物理原点上对中轴距
  const box = new THREE.Box3().setFromObject(root);
  root.position.y -= box.min.y;
  car.updateMatrixWorld(true);

  const wp = new THREE.Vector3();
  function localOf(node) {
    node.getWorldPosition(wp);
    return car.worldToLocal(wp.clone());
  }
  const fl = localOf(modelWheels.wheel_fl.node);
  const fr = localOf(modelWheels.wheel_fr.node);
  const rl = localOf(modelWheels.wheel_rl.node);
  const rr = localOf(modelWheels.wheel_rr.node);
  root.position.x -= (fl.x + fr.x + rl.x + rr.x) / 4;
  root.position.z -= (fl.z + fr.z + rl.z + rr.z) / 4;
  car.updateMatrixWorld(true);

  const rl2 = localOf(modelWheels.wheel_rl.node);
  const rr2 = localOf(modelWheels.wheel_rr.node);
  rearAxleBack = Math.max(0.3, -(rl2.z + rr2.z) / 2);
  rearHalfTrack = (Math.abs(rl2.x) + Math.abs(rr2.x)) / 2;

  if (modelSteer) {
    const sp = localOf(modelSteer);
    cockpitSide = clamp(sp.x, -0.5, 0.5) || 0.36;
    cockpitFwd = sp.z - 0.27;
    cockpitHeight = 1.08;
  }

  // 大灯 / 光束 / 灯晕重定位到新车头
  const lampX = 0.62, lampY = 0.66, lampZ = 2.08;
  headlightL.position.set(-lampX, lampY, lampZ);
  headlightR.position.set(lampX, lampY, lampZ);
  lensGlowL.position.set(-lampX, lampY, lampZ + 0.08);
  lensGlowR.position.set(lampX, lampY, lampZ + 0.08);
  if (beamMeshes[0]) beamMeshes[0].position.set(-lampX, lampY, 15.3);
  if (beamMeshes[1]) beamMeshes[1].position.set(lampX, lampY, 15.3);

  bodyGroup.visible = false;
  wheelGroups.forEach(function (g) { g.visible = false; });
  carModel = root;

  const size = box.getSize(new THREE.Vector3());
  console.log('[Ferrari] size=' + size.x.toFixed(2) + 'x' + size.y.toFixed(2) + 'x' + size.z.toFixed(2) +
    ' rearBack=' + rearAxleBack.toFixed(2) + ' rearHalf=' + rearHalfTrack.toFixed(2) +
    ' cockpit=' + cockpitSide.toFixed(2) + ',' + cockpitFwd.toFixed(2) + ',' + cockpitHeight.toFixed(2));

  updateNight(0);
  setVehicleReady();
}

function embeddedBytes(id) {
  const el = document.getElementById(id);
  if (!el) return null;
  const b64 = el.textContent.replace(/\s+/g, '');
  if (!b64) return null;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
function embeddedText(id) {
  const bytes = embeddedBytes(id);
  return bytes ? new TextDecoder().decode(bytes) : '';
}
function loadFerrari() {
  const el = $('load');
  if (el) el.textContent = '正在加载 Ferrari 458 模型…';
  if (!THREE.GLTFLoader || !THREE.DRACOLoader) {
    setVehicleReady('内置 GLTFLoader / DRACOLoader 缺失，已使用备用车辆。<br><small>请使用较新的 Chrome / Edge 浏览器打开。</small>');
    return;
  }
  let glb = null, wrapper = '', wasm = null;
  try { glb = embeddedBytes('ferrariGlbB64'); } catch (e) { glb = null; }
  try { wrapper = embeddedText('dracoWrapperB64'); } catch (e) { wrapper = ''; }
  try { wasm = embeddedBytes('dracoWasmB64'); } catch (e) { wasm = null; }
  if (!glb || !glb.length || !wrapper || !wasm || !wasm.length) {
    setVehicleReady('内置车辆模型数据缺失，已使用备用车辆。<br><small>请重新获取完整的单文件版本。</small>');
    return;
  }
  const loader = new THREE.GLTFLoader();
  const draco = new THREE.DRACOLoader();
  // 用内嵌解码器替代本地文件加载，file:// 下也能直接解码
  draco._loadLibrary = function (url) {
    if (url === 'draco_wasm_wrapper.js') return Promise.resolve(wrapper);
    if (url === 'draco_decoder.wasm') return Promise.resolve(wasm.buffer);
    return Promise.reject(new Error('missing embedded draco library: ' + url));
  };
  loader.setDRACOLoader(draco);
  if (el) el.textContent = '正在解析 Ferrari 458 模型…';
  try {
    loader.parse(glb.buffer, '', function (gltf) {
      try { initFerrariModel(gltf); }
      catch (e) {
        console.error('[Ferrari] init failed', e);
        setVehicleReady('车辆模型初始化失败，已使用备用车辆。<br><small>' + (e.message || e) + '</small>');
      }
    }, function (err) {
      console.error('[Ferrari] parse failed', err);
      setVehicleReady('内置车辆模型解析失败，已使用备用车辆。<br><small>请使用较新的 Chrome / Edge 浏览器打开。</small>');
    });
  } catch (e) {
    console.error('[Ferrari] parse exception', e);
    setVehicleReady('内置车辆模型解析异常，已使用备用车辆。<br><small>' + (e.message || e) + '</small>');
  }
  setTimeout(function () {
    if (!vehicleReady) setVehicleReady('车辆模型加载超时，已使用备用车辆。<br><small>请使用较新的 Chrome / Edge 浏览器打开。</small>');
  }, 25000);
}
// ---------- 音频 ----------
let audioCtx = null, master = null, engGain = null, engFilter = null, osc1 = null, osc2 = null,
  skidGain = null, noiseBuf = null, muted = false;
function initAudio() {
  if (audioCtx) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AC();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    master = audioCtx.createGain();
    master.gain.value = muted ? 0 : 0.9;
    master.connect(audioCtx.destination);
    engFilter = audioCtx.createBiquadFilter();
    engFilter.type = 'lowpass'; engFilter.frequency.value = 320; engFilter.Q.value = 1;
    engGain = audioCtx.createGain(); engGain.gain.value = 0;
    osc1 = audioCtx.createOscillator(); osc1.type = 'sawtooth'; osc1.frequency.value = 40;
    osc2 = audioCtx.createOscillator(); osc2.type = 'square'; osc2.frequency.value = 60;
    const g2 = audioCtx.createGain(); g2.gain.value = 0.5;
    osc1.connect(engFilter); osc2.connect(g2); g2.connect(engFilter);
    engFilter.connect(engGain); engGain.connect(master);
    osc1.start(); osc2.start();
    noiseBuf = audioCtx.createBuffer(1, audioCtx.sampleRate * 2, audioCtx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const skidSrc = audioCtx.createBufferSource();
    skidSrc.buffer = noiseBuf; skidSrc.loop = true;
    const skidF = audioCtx.createBiquadFilter();
    skidF.type = 'bandpass'; skidF.frequency.value = 950; skidF.Q.value = 0.7;
    skidGain = audioCtx.createGain(); skidGain.gain.value = 0;
    skidSrc.connect(skidF); skidF.connect(skidGain); skidGain.connect(master);
    skidSrc.start();
  } catch (e) { audioCtx = null; }
}
function thud() {
  if (!audioCtx) return;
  try {
    const src = audioCtx.createBufferSource();
    src.buffer = noiseBuf;
    const f = audioCtx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 220;
    const g = audioCtx.createGain();
    g.gain.setValueAtTime(0.6, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.28);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(); src.stop(audioCtx.currentTime + 0.3);
  } catch (e) { }
}

// ---------- 输入 ----------
const keys = { up: false, down: false, left: false, right: false, hand: false };
let steerTarget = 0, throttle = 0, brake = 0, hand = 0;
const keyMap = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  Space: 'hand'
};
let helpOpen = false;
window.addEventListener('keydown', function (e) {
  initAudio();
  if (helpOpen && e.code !== 'Escape' && e.code !== 'KeyH') return;
  if (keyMap[e.code]) { keys[keyMap[e.code]] = true; if (e.code === 'Space' || e.code.indexOf('Arrow') === 0) e.preventDefault(); return; }
  if (e.code === 'KeyR') resetCar();
  if (e.code === 'KeyC') cycleCam();
  if (e.code === 'KeyP') cyclePaint();
  if (e.code === 'KeyN') { nightMode = !nightMode; }
  if (e.code === 'KeyM') toggleMute();
  if (e.code === 'KeyQ') { qualityIdx = (qualityIdx + 1) % QUALITY.length; setQuality(); }
  if (e.code === 'KeyF') { try { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); } catch (err) { } }
  if (e.code === 'Escape' || e.code === 'KeyH') { helpOpen = !helpOpen; $('help').style.display = helpOpen ? 'flex' : 'none'; }
});
window.addEventListener('keyup', function (e) {
  if (keyMap[e.code]) keys[keyMap[e.code]] = false;
});
function toggleMute() {
  muted = !muted;
  $('indMute').style.display = muted ? '' : 'none';
  if (master && audioCtx) master.gain.setTargetAtTime(muted ? 0 : 0.9, audioCtx.currentTime, 0.05);
}

// 相机旋转（鼠标/触摸拖动）
let dragCam = false, lastPX = 0, lastPY = 0, yawOff = 0, pitchOff = 0.16, zoom = 1, lastOrbitT = 0;
const canvasEl = $('c');
canvasEl.addEventListener('pointerdown', function (e) {
  initAudio();
  dragCam = true; lastPX = e.clientX; lastPY = e.clientY;
  canvasEl.setPointerCapture(e.pointerId);
});
canvasEl.addEventListener('pointermove', function (e) {
  if (!dragCam) return;
  const dx = e.clientX - lastPX, dy = e.clientY - lastPY;
  lastPX = e.clientX; lastPY = e.clientY;
  yawOff += dx * 0.005;
  pitchOff = clamp(pitchOff + dy * 0.004, -0.55, 0.9);
  lastOrbitT = performance.now();
});
canvasEl.addEventListener('pointerup', function () { dragCam = false; });
canvasEl.addEventListener('wheel', function (e) {
  e.preventDefault();
  zoom = clamp(zoom * Math.exp(e.deltaY * 0.0012), 0.45, 1.9);
}, { passive: false });
canvasEl.addEventListener('contextmenu', function (e) { e.preventDefault(); });

// 触屏按钮
const IS_TOUCH = PLATFORM === 'mobile' ? true : PLATFORM === 'desktop' ? false : (('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (typeof location !== 'undefined' && /[?&]touch=1/.test(location.search)));
if (IS_TOUCH) { $('touchUI').style.display = 'block'; document.body.classList.add('touch'); }
if (/[?&](hud=0|photo=1)/.test(location.search)) {
  $('hud').style.display = 'none';
  $('touchUI').style.display = 'none';
  $('vignette').style.display = 'none';
}
const touchMap = { gas: 'up', brake: 'down', hand: 'hand', left: 'left', right: 'right' };
document.querySelectorAll('.tBtn').forEach(function (b) {
  function press(ev) {
    initAudio(); ev.preventDefault();
    const k = b.getAttribute('data-k');
    if (k === 'reset') { resetCar(); return; }
    if (k === 'cam') { cycleCam(); return; }
    if (k === 'night') { nightMode = !nightMode; return; }
    keys[touchMap[k]] = true;
    if (k === 'hand') keys.hand = true;
  }
  function release() {
    const k = b.getAttribute('data-k');
    if (touchMap[k]) keys[touchMap[k]] = false;
  }
  b.addEventListener('pointerdown', press);
  b.addEventListener('pointerup', release);
  b.addEventListener('pointerleave', release);
  b.addEventListener('pointercancel', release);
});
// 横屏提示
function checkRotate() {
  $('rotateHint').style.display = (!NOROTATE_DEBUG && IS_TOUCH && window.innerHeight > window.innerWidth) ? 'flex' : 'none';
}
$('helpClose').addEventListener('click', function () {
  helpOpen = false;
  $('help').style.display = 'none';
});
window.addEventListener('resize', function () {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  applyRenderSize();
  checkRotate();
});
checkRotate();

// ---------- 游戏状态 ----------
const carPos = new THREE.Vector3();
let heading = 0;
let vF = 0, vL = 0;
let wvx = 0, wvz = 0; // 世界速度分量：车头转动时速度方向保留惯性，形成侧滑
let steerInput = 0;
let wheelSpin = 0, burnoutSpin = 0;
let nearestIdx = 60;
let nightMode = /[?&]night=1/.test(location.search), night = 0;
if (/[?&]drift=1/.test(location.search)) { keys.up = true; keys.hand = true; keys.left = true; }
else if (/[?&]auto=1/.test(location.search)) { keys.up = true; }
let shake = 0;
let progress = 0, crossedHalf = true;
let lap = 0, lapStart = 0, lastLap = 0, bestLap = 0, sessionT = 0;
let camMode = 0;
try {
  const dq = new URLSearchParams(location.search);
  if (dq.get('zoom')) zoom = clamp(parseFloat(dq.get('zoom')) || 1, 0.3, 2.0);
  if (dq.get('cam')) camMode = Math.max(0, Math.min(2, parseInt(dq.get('cam'), 10) || 0));
  if (dq.get('yaw')) yawOff = parseFloat(dq.get('yaw')) || 0;
  if (dq.get('pitch')) pitchOff = clamp(parseFloat(dq.get('pitch')) || 0.16, -0.55, 0.9);
} catch (e) {}
const CAM_MODES = [
  { name: '后视 · 近景', dist: 5.6, height: 1.75 },
  { name: '后视 · 远景', dist: 8.8, height: 2.95 },
  { name: '驾驶舱视角', dist: 0, height: 0 }
];

// 画质档位（Q 切换）
const QUALITY = [
  { name: '低画质', ratio: 1, shadow: 1024 },
  { name: '中画质', ratio: 1.5, shadow: 1536 },
  { name: '高画质', ratio: 2, shadow: 2048 }
];
let qualityIdx = PLATFORM === 'mobile' ? 1 : 2;
try {
  const qq = new URLSearchParams(location.search).get('quality');
  if (qq === '0' || qq === '1' || qq === '2') qualityIdx = parseInt(qq, 10);
} catch (e) {}

function applyRenderSize(scale) {
  const q = QUALITY[qualityIdx];
  const dprCap = Math.min(window.devicePixelRatio || 1, 2);
  const base = Math.min(dprCap, q.ratio);
  const s = scale === undefined ? (perf ? perf.state().scale : 1) : scale;
  const pr = Math.max(0.35, Math.min(2, base * s));
  renderer.setPixelRatio(pr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  post.setSize(window.innerWidth, window.innerHeight, pr);
}

function setQuality() {
  const q = QUALITY[qualityIdx];
  sun.shadow.mapSize.set(q.shadow, q.shadow);
  if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  post.setQuality(qualityIdx);
  if (env) env.setQuality(qualityIdx);
  if (perf) perf.setQuality(qualityIdx);
  else applyRenderSize(1);
  toast('画质 · ' + q.name);
}

function cycleCam() {
  camMode = (camMode + 1) % CAM_MODES.length;
  flashCam(CAM_MODES[camMode].name);
}
function cyclePaint() {
  paintIdx = (paintIdx + 1) % paintColors.length;
  paintMat.color.set(paintColors[paintIdx]).convertSRGBToLinear();
  flashCam('车漆 · ' + paintColors[paintIdx]);
}
function flashCam(t) {
  const el = $('camName');
  el.textContent = t; el.classList.add('show');
  clearTimeout(el._t); el._t = setTimeout(function () { el.classList.remove('show'); }, 1300);
}

function findNearest(p, hint) {
  let best = -1, bd = Infinity;
  const lo = hint >= 0 ? Math.max(0, hint - 60) : 0;
  const hi = hint >= 0 ? Math.min(N, hint + 61) : N;
  for (let i = lo; i < hi; i++) {
    const dx = samples[i].x - p.x, dz = samples[i].z - p.z;
    const d = dx * dx + dz * dz;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}
function resetCar() {
  const i = findNearest(carPos, nearestIdx);
  nearestIdx = i;
  carPos.copy(samples[i]);
  heading = Math.atan2(tan[i].x, tan[i].z);
  vF = vL = 0; wvx = wvz = 0; wheelSpin = burnoutSpin = 0;
  camYawReady = false;
  toast('已复位到赛道');
}
function toast(t) {
  const el = $('toast');
  el.textContent = t; el.classList.add('show');
  clearTimeout(el._t); el._t = setTimeout(function () { el.classList.remove('show'); }, 1500);
}

// 胎印 / 粒子（对象池，主循环内不 new）
const MAX_MARKS = 240;
const markGeo = new THREE.PlaneGeometry(0.42, 0.55);
markGeo.rotateX(-Math.PI / 2);
const markBirth = new Float32Array(MAX_MARKS);
for (let i = 0; i < MAX_MARKS; i++) markBirth[i] = -999;
markGeo.setAttribute('aBirth', new THREE.InstancedBufferAttribute(markBirth, 1));
const markMat = new THREE.MeshBasicMaterial({
  color: 0x0c0c0e, transparent: true, opacity: 0.36,
  depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1
});
let markShader = null;
markMat.onBeforeCompile = function (shader) {
  shader.uniforms.uMarkTime = { value: 0 };
  shader.vertexShader = 'attribute float aBirth;\nuniform float uMarkTime;\nvarying float vMarkAge;\n' + shader.vertexShader;
  shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
    '#include <begin_vertex>\nvMarkAge = uMarkTime - aBirth;');
  shader.fragmentShader = 'varying float vMarkAge;\n' + shader.fragmentShader;
  shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>',
    '#include <color_fragment>\nfloat markFade = clamp(1.0 - vMarkAge / 14.0, 0.0, 1.0);\ndiffuseColor.a *= markFade;\nif (markFade <= 0.001) discard;');
  markShader = shader;
};
const markMesh = new THREE.InstancedMesh(markGeo, markMat, MAX_MARKS);
markMesh.count = 0;
markMesh.renderOrder = 2;
markMesh.frustumCulled = false;
scene.add(markMesh);
let markCursor = 0;
const _markMatrix = new THREE.Matrix4();
const _markQuat = new THREE.Quaternion();
const _markEuler = new THREE.Euler();
const _markPos = new THREE.Vector3();
const _markScale = new THREE.Vector3(1, 1, 1);
function addMark(x, z, yaw) {
  const i = markCursor % MAX_MARKS;
  markCursor++;
  _markEuler.set(0, yaw, 0); _markQuat.setFromEuler(_markEuler);
  _markPos.set(x, carPos.y + 0.06, z);
  _markMatrix.compose(_markPos, _markQuat, _markScale);
  markMesh.setMatrixAt(i, _markMatrix);
  markBirth[i] = sessionT;
  markGeo.attributes.aBirth.needsUpdate = true;
  markMesh.instanceMatrix.needsUpdate = true;
  if (markMesh.count < MAX_MARKS) markMesh.count = Math.min(MAX_MARKS, markMesh.count + 1);
}

const MAX_PARTICLES = 72;
let particleLimit = MAX_PARTICLES;
const particles = [];
for (let i = 0; i < MAX_PARTICLES; i++) {
  const mat = new THREE.SpriteMaterial({ map: smokeTex, transparent: true, opacity: 0, depthWrite: false });
  const m = new THREE.Sprite(mat);
  m.visible = false;
  scene.add(m);
  particles.push({ m: m, active: false, age: 0, life: 1, grow: true, size: 1 });
}
function spawnParticle(x, y, z, tex, grow, size) {
  const cap = Math.min(MAX_PARTICLES, particleLimit);
  let slot = null;
  for (let i = 0; i < cap; i++) { if (!particles[i].active) { slot = particles[i]; break; } }
  if (!slot) return;
  slot.active = true; slot.age = 0; slot.life = rand(0.45, 0.7);
  slot.grow = grow; slot.size = (size || 1) * rand(0.7, 1.2);
  const m = slot.m;
  m.visible = true;
  m.material.map = tex;
  m.material.opacity = 0.55;
  m.position.set(x, y, z);
  m.scale.set(slot.size, slot.size, 1);
}

// ---------- 物理 ----------
const MAXV = 63, ACCEL = 15, BRAKE = 24, REV_MAX = 13;
const MAX_STEER = 0.44, WHEELBASE = 2.65;
const GRIP = 8.5, GRIP_HAND = 1.05, GRIP_OFF = 3.2, OFFROAD_DRAG = 1.5;
let fwd = new THREE.Vector3(0, 0, 1), right = new THREE.Vector3(1, 0, 0);
const _cptA = new THREE.Vector3(), _cptB = new THREE.Vector3();
const _cpts = [_cptA, _cptB];

function stepPhysics(dt) {
  throttle = keys.up ? 1 : 0;
  brake = keys.down ? 1 : 0;
  hand = keys.hand ? 1 : 0;
  // 本作 heading 正方向为车辆左侧（+X），因此左转取正、右转取负
  const steerRaw = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
  steerTarget = steerRaw;
  steerInput += (steerTarget - steerInput) * clamp(dt * 9, 0, 1);
  if (Math.abs(steerInput) < 0.01) steerInput = 0;

  fwd.set(Math.sin(heading), 0, Math.cos(heading));
  right.set(Math.cos(heading), 0, -Math.sin(heading));

  // 惯性侧滑：把世界速度分解到当前车体坐标
  vF = wvx * fwd.x + wvz * fwd.z;
  vL = wvx * right.x + wvz * right.z;

  // 离赛道距离
  const p = samples[nearestIdx];
  const lat = (carPos.x - p.x) * nrm[nearestIdx].x + (carPos.z - p.z) * nrm[nearestIdx].z;
  const offroad = Math.abs(lat) > ROAD_W + 0.3;

  // 纵向力
  if (throttle > 0 && !brake) {
    vF += ACCEL * (1 - clamp(Math.max(0, vF) / MAXV, 0, 1) * 0.55) * dt;
  } else if (throttle > 0 && brake) { // 原地烧胎
    vF *= 1 - 1.5 * dt;
  }
  if (brake > 0 && throttle === 0) {
    if (vF > 0.5) vF -= BRAKE * dt;                      // 刹车
    else if (vF > -REV_MAX) vF = Math.max(vF - 9 * dt, -REV_MAX); // 倒车
  } else if (throttle === 0 && brake === 0 && Math.abs(vF) < 0.3) {
    vF *= 1 - 4 * dt;
  }
  // 阻力
  const drag = 0.015 * vF + 0.0011 * vF * Math.abs(vF) + (offroad ? OFFROAD_DRAG * Math.sign(vF) : 0) + (hand ? 6 * Math.sign(vF) : 0);
  vF -= drag * dt;
  vF = clamp(vF, -REV_MAX, MAXV);

  // 转向：自行车模型 + 速度相关转向角，低速灵活、高速稳健
  let yawRate = 0;
  const spd = Math.abs(vF);
  if (spd > 0.3) {
    const steerAngle = steerInput * MAX_STEER / (1 + spd * 0.05);
    yawRate = (vF / WHEELBASE) * Math.tan(steerAngle);
    // 限制横摆角速度，避免高速一打方向就甩头（约 1.8g 侧向加速度，街机手感）
    const maxYaw = 18 / Math.max(spd, 1);
    yawRate = clamp(yawRate, -maxYaw, maxYaw);
    if (hand && spd > 3) yawRate += steerInput * 1.0 * Math.sign(vF);
  }
  heading += yawRate * dt;

  // 侧向抓地：手刹时保留更多侧滑，形成漂移
  const grip = hand ? GRIP_HAND : (offroad ? GRIP_OFF : GRIP);
  vL *= Math.exp(-grip * dt);
  vL = clamp(vL, -26, 26);

  // 车头已经转动，但速度方向保持惯性（侧滑），再合成世界速度
  wvx = fwd.x * vF + right.x * vL;
  wvz = fwd.z * vF + right.z * vL;
  carPos.x += wvx * dt;
  carPos.z += wvz * dt;
  /* 路面高度；离开路面后采样地形高度，避免悬空。 */
  const surfaceY = offroad && env && env.heightAt ? env.heightAt(carPos.x, carPos.z) : p.y;
  carPos.y = surfaceY + 0.03;

  // 碰撞：墙
  let hitWall = false;
  _cptA.set(carPos.x + fwd.x * 1.9, 0, carPos.z + fwd.z * 1.9);
  _cptB.set(carPos.x - fwd.x * 1.9, 0, carPos.z - fwd.z * 1.9);
  const cpts = _cpts;
  for (let wi = 0; wi < walls.length; wi++) {
    const w = walls[wi];
    const cosY = Math.cos(w.yaw), sinY = Math.sin(w.yaw);
    for (let ci = 0; ci < 2; ci++) {
      const cp = cpts[ci];
      const dx = cp.x - w.x, dz = cp.z - w.z;
      const along = dx * cosY + dz * sinY;
      const latoff = dx * -sinY + dz * cosY;
      if (Math.abs(along) < 3.3 && Math.abs(latoff) < 1.5) {
        const s = latoff >= 0 ? 1 : -1;
        const push = 1.5 - Math.abs(latoff);
        carPos.x += -sinY * s * push;
        carPos.z += cosY * s * push;
        const vn = wvx * (-sinY * s) + wvz * (cosY * s);
        if (vn < 0) {
          vF *= 0.55; vL *= 0.3;
          wvx = fwd.x * vF + right.x * vL;
          wvz = fwd.z * vF + right.z * vL;
          hitWall = true;
        }
        break;
      }
    }
    if (hitWall) break;
  }
  if (hitWall) { shake = Math.min(shake + 0.35, 0.5); thud(); }

  // 圈数
  const segLen = Math.max(0.01, samples[(nearestIdx + 1) % N].distanceTo(samples[nearestIdx]));
  const frac = ((carPos.x - p.x) * tan[nearestIdx].x + (carPos.z - p.z) * tan[nearestIdx].z) / segLen;
  const newProg = (nearestIdx + clamp(frac, 0, 1)) / N;
  if (newProg > 0.5) crossedHalf = true;
  if (crossedHalf && progress > 0.85 && newProg < 0.15 && vF > 1 && Math.abs(lat) < 40) {
    crossedHalf = false;
    lap++;
    lastLap = sessionT - lapStart;
    if (lastLap > 0.5 && (bestLap === 0 || lastLap < bestLap)) bestLap = lastLap;
    lapStart = sessionT;
    toast('第 ' + lap + ' 圈 · ' + fmt(lastLap));
  }
  progress = newProg;

  // 车轮转速 / 烧胎
  const burnout = throttle > 0 && hand && Math.abs(vF) < 4;
  if (burnout) burnoutSpin += 26 * dt;
  else burnoutSpin = 0;
  wheelSpin += (vF / 0.35) * dt;

  // 车身姿态
  const rollT = steerInput * clamp(Math.abs(vF) / 22, 0, 1) * 0.055 - clamp(vL, -14, 14) * 0.003 - (Math.abs(lat) > ROAD_W ? Math.sin(sessionT * 40) * 0.02 : 0);
  const aheadS = samples[(nearestIdx + 1) % N], behindS = samples[(nearestIdx - 1 + N) % N];
  const gradeDen = Math.max(0.01, Math.hypot(aheadS.x - behindS.x, aheadS.z - behindS.z));
  const trackPitch = -Math.atan((aheadS.y - behindS.y) / gradeDen);
  const pitchT = -(throttle - brake * 0.8) * 0.02 - hand * 0.012 + trackPitch;
  bodyRoll = lerp(bodyRoll, rollT, clamp(dt * 8, 0, 1));
  bodyPitch = lerp(bodyPitch, pitchT, clamp(dt * 8, 0, 1));
}
let bodyRoll = 0, bodyPitch = 0;

// ---------- 相机 ----------
const camTarget = new THREE.Vector3();
const _lookF = new THREE.Vector3();
const _lookAt = new THREE.Vector3();
const _cockpitDir = new THREE.Vector3();
let camYaw = 0, camYawReady = false;
function shortestAngle(a) {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}
function updateCamera(dt) {
  const mode = CAM_MODES[camMode];
  // 相机朝向带一点滞后：漂移时车身会明显甩出角度
  if (camMode === 2 || !camYawReady) { camYaw = heading; camYawReady = true; }
  else {
    // 漂移时镜头跟得更慢，车身甩出的角度更明显
    const follow = (hand || Math.abs(vL) > 4) ? 2.0 : 3.2;
    camYaw += shortestAngle(heading - camYaw) * clamp(dt * follow, 0, 1);
  }
  const a = camYaw + Math.PI + yawOff;
  _lookF.set(Math.sin(camYaw + yawOff), 0, Math.cos(camYaw + yawOff));
  let tx, ty, tz;
  if (mode.dist > 0) {
    const d = mode.dist * zoom;
    const cosP = Math.cos(pitchOff), sinP = Math.sin(pitchOff);
    tx = carPos.x + Math.sin(a) * d * cosP;
    ty = carPos.y + mode.height + sinP * d;
    tz = carPos.z + Math.cos(a) * d * cosP;
    camTarget.set(tx, ty, tz);
  } else {
    camTarget.set(
      carPos.x + fwd.x * cockpitFwd + right.x * cockpitSide,
      carPos.y + cockpitHeight,
      carPos.z + fwd.z * cockpitFwd + right.z * cockpitSide
    );
  }
  if (camTarget.y < carPos.y + 0.4) camTarget.y = carPos.y + 0.4;

  const k = camMode === 2 ? 1 : clamp(dt * 9, 0, 1);
  camera.position.lerp(camTarget, k);
  if (shake > 0.003) {
    camera.position.x += rand(-1, 1) * shake * 0.22;
    camera.position.y += rand(-1, 1) * shake * 0.22;
    camera.position.z += rand(-1, 1) * shake * 0.22;
    shake *= Math.exp(-5 * dt);
  }
  /* 极轻手持抖动：不改变玩法，只在第三人称加一点呼吸感 */
  if (camMode !== 2) {
    const speedN = clamp(Math.hypot(wvx, wvz) / MAXV, 0, 1);
    const hh = 0.0045 + speedN * 0.008;
    camera.position.x += Math.sin(sessionT * 7.1 + 0.4) * hh;
    camera.position.y += Math.sin(sessionT * 9.3 + 1.7) * hh * 0.65;
  }
  _lookAt.set(
    carPos.x + _lookF.x * 6,
    carPos.y + 1.2 + (camMode === 2 ? pitchOff * 8 : 0),
    carPos.z + _lookF.z * 6
  );
  if (camMode === 2) {
    _cockpitDir.set(_lookF.x, -0.02, _lookF.z);
    _lookAt.copy(camera.position).addScaledVector(_cockpitDir, 30);
  }
  camera.lookAt(_lookAt);
  const targetFov = 62 + (camMode === 2 ? 6 : 0) + clamp(Math.hypot(wvx, wvz) / MAXV, 0, 1) * 8 + (throttle > 0 ? 1.1 : 0);
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov += (targetFov - camera.fov) * clamp(dt * 3, 0, 1);
    camera.updateProjectionMatrix();
  }
}

// ---------- HUD / 小地图 ----------
const mmCtx = $('minimap').getContext('2d');
let mmScale = 1, mmOX = 0, mmOZ = 0;
{
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < N; i++) {
    minX = Math.min(minX, samples[i].x); maxX = Math.max(maxX, samples[i].x);
    minZ = Math.min(minZ, samples[i].z); maxZ = Math.max(maxZ, samples[i].z);
  }
  mmScale = 156 / Math.max(maxX - minX, maxZ - minZ);
  mmOX = (minX + maxX) / 2; mmOZ = (minZ + maxZ) / 2;
}
function fmt(t) {
  if (!t) return '--:--.-';
  const m = Math.floor(t / 60), s = Math.floor(t % 60), d = Math.floor((t % 1) * 10);
  return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s + '.' + d;
}
function updateHUD() {
  const kmh = Math.hypot(wvx, wvz) * 3.6;
  $('speed').textContent = Math.round(kmh);
  let gear = 'N';
  if (vF < -0.5) gear = 'R';
  else if (kmh < 45) gear = '1'; else if (kmh < 80) gear = '2';
  else if (kmh < 120) gear = '3'; else if (kmh < 165) gear = '4';
  else if (kmh < 205) gear = '5'; else gear = '6';
  $('gear').textContent = gear;
  $('clock').textContent = fmt(sessionT);
  $('lapInfo').textContent = '圈 ' + lap + ' · 单圈 ' + fmt(lastLap) + ' · 最佳 ' + fmt(bestLap);
  const dnx = carPos.x - samples[nearestIdx].x, dnz = carPos.z - samples[nearestIdx].z;
  const wrongWay = dnx * dnx + dnz * dnz < 900 && vF > 4 && (fwd.x * tan[nearestIdx].x + fwd.z * tan[nearestIdx].z) < -0.25;
  $('warn').style.display = wrongWay ? '' : 'none';

  // 小地图
  const cx = 88, cy = 88;
  mmCtx.clearRect(0, 0, 176, 176);
  mmCtx.save();
  mmCtx.translate(cx, cy);
  mmCtx.rotate(-heading);
  mmCtx.translate(-carPos.x * mmScale, carPos.z * mmScale);
  mmCtx.strokeStyle = 'rgba(255,255,255,0.85)';
  mmCtx.lineWidth = 4;
  mmCtx.beginPath();
  for (let i = 0; i <= N; i += 8) {
    const k = i % N;
    const px = samples[k].x * mmScale, py = -samples[k].z * mmScale;
    if (i === 0) mmCtx.moveTo(px, py); else mmCtx.lineTo(px, py);
  }
  mmCtx.stroke();
  mmCtx.restore();
  // 车
  mmCtx.save();
  mmCtx.translate(cx, cy);
  mmCtx.fillStyle = '#ffd34d';
  mmCtx.strokeStyle = 'rgba(0,0,0,0.7)';
  mmCtx.lineWidth = 1.5;
  mmCtx.beginPath();
  mmCtx.moveTo(0, -7); mmCtx.lineTo(5, 5.5); mmCtx.lineTo(-5, 5.5);
  mmCtx.closePath(); mmCtx.fill(); mmCtx.stroke();
  mmCtx.restore();
}

// ---------- 日夜 ----------
const fogDay = new THREE.Color(0xd9bf98), fogNight = new THREE.Color(0x0a1220);
const bgDay = new THREE.Color(0xd9bf98), bgNight = new THREE.Color(0x070c16);
const sunDayColor = new THREE.Color(0xffd9a8);
const sunNightColor = new THREE.Color(0x9cbfe8);
let _nightDir = new THREE.Vector3();
const _envState = { carPos: null, night: 0 };
function updateNight(dt) {
  night += (nightMode ? 1 : 0) * dt * 0.9 - night * dt * 0.9;
  night = clamp(night, 0, 1);

  /* env 负责天空、地面、草、云影、雾色、环境反射昼夜切换 */
  _envState.carPos = carPos; _envState.night = night;
  env.update(dt, _envState);

  hemi.intensity = lerp(0.36, 0.20, night);
  amb.intensity = lerp(0.08, 0.08, night);
  sun.intensity = lerp(2.60, 0.34, night);
  sun.color.copy(sunDayColor).lerp(sunNightColor, night);
  _nightDir.copy(env.sunDir);
  sun.position.set(carPos.x + _nightDir.x * 160, carPos.y + _nightDir.y * 160, carPos.z + _nightDir.z * 160);
  sun.target.position.copy(carPos);

  scene.fog.color.copy(fogDay).lerp(fogNight, night);
  scene.background.copy(bgDay).lerp(bgNight, night);

  headlightL.intensity = night * 3.2;
  headlightR.intensity = night * 3.2;
  headMat.emissiveIntensity = 0.15 + night * 1.8;
  tailMat.emissiveIntensity = 0.55 + (brake > 0 ? 1.8 : 0) + night * 0.9;
  beamMat.opacity = night * 0.24;
  lensGlowL.material.opacity = lensGlowR.material.opacity = night * 0.85;
  lightPool.material.opacity = night * 0.32;
  lightPool.position.set(carPos.x + fwd.x * 2, carPos.y + 0.07, carPos.z + fwd.z * 2);
  if (contactShadow) contactShadow.material.opacity = 0.62 - night * 0.25;
}

// ---------- 车灯指向 ----------
function updateHeadlights() {
  const hlx = carPos.x + fwd.x * 14, hlz = carPos.z + fwd.z * 14;
  headlightL.target.position.set(hlx, carPos.y + 0.2, hlz);
  headlightR.target.position.set(hlx, carPos.y + 0.2, hlz);
}

// ---------- 视觉更新 ----------
function updateCarVisual(dt) {
  car.position.set(carPos.x, carPos.y, carPos.z);
  car.rotation.y = heading;
  contactShadow.position.set(carPos.x, carPos.y + 0.045, carPos.z);
  contactShadow.rotation.y = heading;
  bodyGroup.rotation.z = bodyRoll;
  bodyGroup.rotation.x = bodyPitch;
  for (let i = 0; i < 4; i++) {
    wheelSpins[i].rotation.x = wheelSpin + (i >= 2 ? burnoutSpin : 0);
    wheelGroups[i].rotation.y = i < 2 ? steerInput * 0.55 : 0;
  }
  if (carModel) animateFerrari();
  // 烧胎/漂移效果
  const spdTot = Math.hypot(wvx, wvz);
  const drifting = Math.abs(vL) > 4 && spdTot > 6;
  const burnout = throttle > 0 && hand && Math.abs(vF) < 4;
  /* dt 缩放生成率：60/90/120fps 下粒子密度一致 */
  const driftTick = Math.random() < Math.min(1, dt * 48);
  const markTick = Math.random() < Math.min(1, dt * 42);
  if ((drifting || burnout) && driftTick) {
    for (let si = 0; si < 2; si++) {
      const side = si === 0 ? -1 : 1;
      const wx = carPos.x - fwd.x * rearAxleBack + right.x * side * rearHalfTrack;
      const wz = carPos.z - fwd.z * rearAxleBack + right.z * side * rearHalfTrack;
      if (drifting && markTick) addMark(wx, wz, Math.atan2(wvx, wvz));
      spawnParticle(wx, carPos.y + 0.35, wz, smokeTex, true, 1.3);
      if (drifting) spawnParticle(wx, carPos.y + 0.5, wz, smokeTex, true, 1.05);
    }
  }
  if (Math.abs(vF) > 6 && Math.abs((carPos.x - samples[nearestIdx].x) * nrm[nearestIdx].x + (carPos.z - samples[nearestIdx].z) * nrm[nearestIdx].z) > ROAD_W && Math.random() < Math.min(1, dt * 21)) {
    const wx = carPos.x - fwd.x * rearAxleBack, wz = carPos.z - fwd.z * rearAxleBack;
    spawnParticle(wx, carPos.y + 0.3, wz, dustTex, true);
  }
}
function updateParticles(dt) {
  for (let i = 0; i < MAX_PARTICLES; i++) {
    const p = particles[i];
    if (!p.active) continue;
    p.age += dt;
    const t = p.age / p.life;
    if (t >= 1) {
      p.active = false; p.m.visible = false;
      continue;
    }
    p.m.material.opacity = 0.62 * (1 - t);
    const sc = (0.7 + t * 1.6) * p.size;
    p.m.scale.set(sc, sc, 1);
    p.m.position.y += dt * 0.8;
  }
  if (markShader) markShader.uniforms.uMarkTime.value = sessionT;
}

// ---------- 音频更新 ----------
function updateAudio(dt) {
  if (!audioCtx) return;
  try {
    const t = audioCtx.currentTime;
    const rpm = 950 + clamp(Math.abs(vF), 0, MAXV) / MAXV * 5400 + (throttle > 0 ? 550 : 0) + (hand ? 700 : 0);
    const f = rpm / 60 * 2;
    osc1.frequency.setTargetAtTime(f + 8, t, 0.05);
    osc2.frequency.setTargetAtTime(f * 1.5, t, 0.05);
    engGain.gain.setTargetAtTime(0.035 + throttle * 0.035 + clamp(Math.abs(vF) / MAXV, 0, 1) * 0.02, t, 0.08);
    engFilter.frequency.setTargetAtTime(240 + rpm * 0.05, t, 0.1);
    const driftAmt = clamp(Math.abs(vL) / 8, 0, 1) * (Math.hypot(wvx, wvz) > 6 ? 1 : 0);
    skidGain.gain.setTargetAtTime(driftAmt * 0.22 + (hand && Math.hypot(wvx, wvz) < 8 && throttle > 0 ? 0.12 : 0), t, 0.06);
  } catch (e) { }
}

// ---------- 主循环（rAF timestamp + 真实 dt）----------
let lastTs = 0;
const _postState = { sunWorld: null, sunColor: null, night: 0 };
function loop(ts) {
  requestAnimationFrame(loop);
  if (!lastTs) lastTs = ts;
  let dt = (ts - lastTs) / 1000;
  lastTs = ts;
  if (!(dt > 0)) dt = 0;
  if (dt > 0.05) dt = 0.05;
  if (perf) perf.sample(ts);
  if (vehicleReady && !helpOpen) {
    stepPhysics(dt);
    sessionT += dt;
    const ndx = carPos.x - samples[nearestIdx].x, ndz = carPos.z - samples[nearestIdx].z;
    nearestIdx = findNearest(carPos, ndx * ndx + ndz * ndz > 6400 ? -1 : nearestIdx);
    updateCarVisual(dt);
    updateCamera(dt);
    updateNight(dt);
    updateHeadlights();
    updateParticles(dt);
    updateAudio(dt);
    updateHUD();
  }
  _postState.sunWorld = sun.position;
  _postState.sunColor = sun.color;
  _postState.night = night;
  post.render(dt, _postState);
}

// 自适应控制器（R1：只接分辨率/后期，环境密度等 R2 接入）
perf = window.OR.Perf.create({
  isMobile: IS_TOUCH,
  applyScale: function (scale) { applyRenderSize(scale); },
  applyGeometry: function (level) {
    if (env && env.setPerfLevel) env.setPerfLevel(level);
    const q = QUALITY[qualityIdx];
    let shadow = q.shadow;
    if (level >= 8) shadow = 512;
    else if (level >= 6) shadow = Math.min(shadow, 1024);
    else if (level >= 5) shadow = Math.min(shadow, 1536);
    if (sun.shadow.mapSize.x !== shadow) {
      sun.shadow.mapSize.set(shadow, shadow);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
    particleLimit = level >= 8 ? 24 : level >= 7 ? 36 : level >= 6 ? 54 : MAX_PARTICLES;
  },
  applyPost: function (level) { post.setPerfLevel(level); },
  getDebug: function () { return post.getDebug(); }
});
post.setQuality(qualityIdx);
if (env) env.setQuality(qualityIdx);
perf.setQuality(qualityIdx);

{
  // 初始发车
  carPos.copy(samples[60]); carPos.y = samples[60].y + 0.03;
  heading = Math.atan2(tan[60].x, tan[60].z);
  nearestIdx = 60;
  camera.position.set(carPos.x - fwd.x * 6, carPos.y + 2.2, carPos.z - fwd.z * 6);
  loadFerrari();
  requestAnimationFrame(loop);
}
window.addEventListener('visibilitychange', function () {
  if (!document.hidden) lastTs = 0;
});
})();

