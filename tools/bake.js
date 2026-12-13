/* ============================================================
   Hulunbuir GT · tools/bake.js
   Offline, dependency-free procedural asset baker.
   Generates PNG (RGB/RGBA/R8), Radiance RGBE HDR and grass JSON.
   Usage:
     node tools/bake.js
     node tools/bake.js --only sky
     node tools/bake.js --only meadow
     node tools/bake.js --only dirt
     node tools/bake.js --only props
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT = path.resolve(__dirname, '..', 'assets');
const PROC = path.join(OUT, 'procedural');
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(PROC, { recursive: true });
/* The four live surface/sky files are CC0 replacements; bake writes their
   procedural fallbacks into assets/procedural so it cannot overwrite CC0. */
function outDir(name) { return /^(meadow_|dirt_|sky_golden\.)/.test(name) ? PROC : OUT; }

const TAU = Math.PI * 2;

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function mix(a, b, t) { return a + (b - a) * t; }
function smoothstep(a, b, x) { const t = clamp((x - a) / (b - a || 1e-9), 0, 1); return t * t * (3 - 2 * t); }
function smooth(t) { return t * t * (3 - 2 * t); }
function fract(x) { return x - Math.floor(x); }

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/* ---------- periodic value noise / fbm ---------- */
function hash2(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ h >>> 13, 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoise(x, y, px, py, seed) {
  const xf = x * px, yf = y * py;
  const ix = Math.floor(xf), iy = Math.floor(yf);
  const fx = smooth(xf - ix), fy = smooth(yf - iy);
  const x0 = ((ix % px) + px) % px, x1 = (x0 + 1) % px;
  const y0 = ((iy % py) + py) % py, y1 = (y0 + 1) % py;
  const a = hash2(x0, y0, seed), b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed), d = hash2(x1, y1, seed);
  return mix(mix(a, b, fx), mix(c, d, fx), fy);
}
function fbm(x, y, oct, freq, seed, gain) {
  gain = gain || 0.5;
  let sum = 0, amp = 1, norm = 0, f = freq, s = seed | 0;
  for (let i = 0; i < oct; i++) {
    sum += amp * vnoise(x, y, Math.max(1, f | 0), Math.max(1, f | 0), s);
    norm += amp;
    amp *= gain; f *= 2; s = Math.imul(s + 1013, 668265263);
  }
  return sum / norm;
}

/* ---------- PNG writer ---------- */
const CRC_TABLE = (function () {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function chunk(type, data) {
  const b = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([b, data])), 0);
  return Buffer.concat([len, b, data, crc]);
}
function writePNG(name, w, h, data, channels) {
  channels = channels || 3;
  const colorType = channels === 4 ? 6 : channels === 3 ? 2 : 0;
  const row = w * channels;
  const raw = Buffer.alloc((row + 1) * h);
  const src = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  for (let y = 0; y < h; y++) {
    raw[y * (row + 1)] = 0;
    src.copy(raw, y * (row + 1) + 1, y * row, (y + 1) * row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = colorType; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
  fs.writeFileSync(path.join(outDir(name), name), png);
  console.log('  ' + name.padEnd(26) + (png.length / 1048576).toFixed(2) + ' MB');
}

/* ---------- Radiance HDR writer ---------- */
function encodeHDRChannel(vals, w) {
  const out = [];
  let i = 0;
  while (i < w) {
    let run = 1;
    while (i + run < w && vals[i + run] === vals[i] && run < 127) run++;
    if (run >= 4) {
      out.push(128 + run, vals[i]);
      i += run;
    } else {
      let n = 0;
      const start = i;
      while (i < w && n < 128) {
        let r = 1;
        while (i + r < w && vals[i + r] === vals[i] && r < 4) r++;
        if (r >= 4) break;
        i++; n++;
      }
      out.push(n);
      for (let k = 0; k < n; k++) out.push(vals[start + k]);
    }
  }
  return out;
}
function writeHDR(name, w, h, rgb) {
  const parts = [Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ' + h + ' +X ' + w + '\n', 'ascii')];
  const ch = [new Uint8Array(w), new Uint8Array(w), new Uint8Array(w), new Uint8Array(w)];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 3;
      const r = rgb[o], g = rgb[o + 1], b = rgb[o + 2];
      const v = Math.max(r, g, b);
      if (v < 1e-32) {
        ch[0][x] = ch[1][x] = ch[2][x] = ch[3][x] = 0;
      } else {
        const e = Math.ceil(Math.log2(v));
        const scale = Math.pow(2, -e + 8);
        ch[0][x] = clamp(Math.floor(r * scale), 0, 255);
        ch[1][x] = clamp(Math.floor(g * scale), 0, 255);
        ch[2][x] = clamp(Math.floor(b * scale), 0, 255);
        ch[3][x] = clamp(e + 128, 0, 255);
      }
    }
    if (w >= 8 && w < 32768) {
      const scan = Buffer.alloc(4 + w * 4);
      scan[0] = 2; scan[1] = 2; scan[2] = w >> 8; scan[3] = w & 255;
      let off = 4;
      for (let c = 0; c < 4; c++) {
        const enc = encodeHDRChannel(ch[c], w);
        for (let i = 0; i < enc.length; i++) scan[off++] = enc[i];
      }
      parts.push(scan.slice(0, off));
    } else {
      const scan = Buffer.alloc(w * 4);
      for (let x = 0; x < w; x++) {
        scan[x * 4] = ch[0][x]; scan[x * 4 + 1] = ch[1][x];
        scan[x * 4 + 2] = ch[2][x]; scan[x * 4 + 3] = ch[3][x];
      }
      parts.push(scan);
    }
  }
  const buf = Buffer.concat(parts);
  fs.writeFileSync(path.join(outDir(name), name), buf);
  console.log('  ' + name.padEnd(26) + (buf.length / 1048576).toFixed(2) + ' MB');
}

/* ---------- helpers ---------- */
function normalMapFromHeight(height, w, h, strength) {
  const out = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    const ym = (y + h - 1) % h, yp = (y + 1) % h;
    for (let x = 0; x < w; x++) {
      const xm = (x + w - 1) % w, xp = (x + 1) % w;
      const dx = (height[y * w + xp] - height[y * w + xm]) * strength;
      const dy = (height[yp * w + x] - height[ym * w + x]) * strength;
      let nx = -dx, ny = -dy, nz = 1;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= inv; ny *= inv; nz *= inv;
      const o = (y * w + x) * 3;
      out[o] = (nx * 0.5 + 0.5) * 255;
      out[o + 1] = (ny * 0.5 + 0.5) * 255;
      out[o + 2] = (nz * 0.5 + 0.5) * 255;
    }
  }
  return out;
}
function stamp(buf, w, h, cx, cy, rx, ry, r, g, b, alpha, channels) {
  channels = channels || 3;
  const x0 = Math.floor(cx - rx), x1 = Math.ceil(cx + rx);
  const y0 = Math.floor(cy - ry), y1 = Math.ceil(cy + ry);
  for (let y = y0; y <= y1; y++) {
    const yy = ((y % h) + h) % h;
    for (let x = x0; x <= x1; x++) {
      const xx = ((x % w) + w) % w;
      const dx = (x - cx) / rx, dy = (y - cy) / ry;
      const d = dx * dx + dy * dy;
      if (d > 1) continue;
      const a = alpha * (1 - d) * (1 - d);
      const o = (yy * w + xx) * channels;
      if (channels === 4) {
        buf[o] = clamp(mix(buf[o] / 255, r, a) * 255, 0, 255);
        buf[o + 1] = clamp(mix(buf[o + 1] / 255, g, a) * 255, 0, 255);
        buf[o + 2] = clamp(mix(buf[o + 2] / 255, b, a) * 255, 0, 255);
        buf[o + 3] = clamp(buf[o + 3] + a * 255, 0, 255);
      } else {
        buf[o] = mix(buf[o], r, a);
        buf[o + 1] = mix(buf[o + 1], g, a);
        buf[o + 2] = mix(buf[o + 2], b, a);
      }
    }
  }
}
function aces(x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0, 1);
}
function toSRGB(x) {
  x = clamp(x, 0, 1);
  return x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

/* ============================================================
   MEADOW
   ============================================================ */
function bakeMeadow() {
  const W = 2048, H = 2048;
  console.log('meadow ' + W + 'x' + H + ' (albedo + normal + rough)');
  const alb = new Float32Array(W * H * 3);
  const height = new Float32Array(W * H);
  const rnd = mulberry32(0x51a7c3);
  for (let y = 0; y < H; y++) {
    const v = y / H;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const macro = fbm(u, v, 4, 3, 101);
      const patch = fbm(u, v, 3, 6, 211);
      const fine = fbm(u, v, 3, 46, 307);
      const grain = fbm(u, v, 2, 160, 401);
      const dry = smoothstep(0.52, 0.76, patch + macro * 0.14);
      const soil = smoothstep(0.70, 0.86, fbm(u, v, 3, 21, 509) + fine * 0.10) * 0.52;
      let r = mix(0.24, 0.57, macro);
      let g = mix(0.36, 0.49, macro);
      let b = mix(0.10, 0.18, macro);
      r = mix(r, 0.70, dry * 0.68); g = mix(g, 0.59, dry * 0.68); b = mix(b, 0.30, dry * 0.68);
      r = mix(r, 0.42, soil); g = mix(g, 0.34, soil); b = mix(b, 0.22, soil);
      const shade = 0.80 + fine * 0.34 + grain * 0.22;
      r = clamp(r * shade, 0, 1); g = clamp(g * shade, 0, 1); b = clamp(b * shade, 0, 1);
      const o = (y * W + x) * 3;
      alb[o] = r; alb[o + 1] = g; alb[o + 2] = b;
      height[y * W + x] = macro * 0.38 + fine * 0.42 + grain * 0.18 - soil * 0.08;
    }
  }
  /* dense fine grass blades: the main close-up detail */
  for (let i = 0; i < 76000; i++) {
    const cx = rnd() * W, cy = rnd() * H;
    const t = rnd();
    let r = 0.20 + t * 0.18, g = 0.34 + t * 0.18, b = 0.09 + t * 0.05;
    if (t > 0.72) { r = 0.55; g = 0.48; b = 0.22; }
    else if (t > 0.5) { r = 0.67; g = 0.59; b = 0.34; }
    const a = 0.10 + rnd() * 0.16;
    stamp(alb, W, H, cx, cy, 0.7 + rnd() * 1.4, 2.5 + rnd() * 7, r, g, b, a, 3);
  }
  /* dry grass tufts */
  for (let i = 0; i < 18000; i++) {
    const cx = rnd() * W, cy = rnd() * H;
    const a = 0.08 + rnd() * 0.13;
    stamp(alb, W, H, cx, cy, 1 + rnd() * 2.2, 3 + rnd() * 9, 0.72, 0.61, 0.32, a, 3);
  }
  /* wildflowers: white / yellow / pale purple */
  for (let i = 0; i < 9000; i++) {
    const cx = rnd() * W, cy = rnd() * H;
    const t = rnd();
    let r = 0.92, g = 0.88, b = 0.70;
    if (t > 0.72) { r = 0.65; g = 0.58; b = 0.88; }
    else if (t > 0.42) { r = 0.94; g = 0.78; b = 0.22; }
    stamp(alb, W, H, cx, cy, 0.8 + rnd() * 1.5, 0.8 + rnd() * 1.5, r, g, b, 0.65 + rnd() * 0.3, 3);
  }
  const alb8 = new Uint8Array(W * H * 3);
  for (let i = 0; i < W * H * 3; i++) alb8[i] = clamp(alb[i] * 255, 0, 255);
  writePNG('meadow_albedo.png', W, H, alb8, 3);
  const nrm = normalMapFromHeight(height, W, H, 7.5);
  writePNG('meadow_normal.png', W, H, nrm, 3);
  const RW = 1024, RH = 1024;
  const rough = new Uint8Array(RW * RH);
  for (let y = 0; y < RH; y++) {
    const v = y / RH;
    for (let x = 0; x < RW; x++) {
      const u = x / RW;
      const dry = smoothstep(0.46, 0.70, fbm(u, v, 3, 5, 211));
      const wet = smoothstep(0.42, 0.68, fbm(u, v, 3, 11, 601));
      const soil = smoothstep(0.66, 0.80, fbm(u, v, 3, 8, 509));
      const r = clamp(0.78 + dry * 0.16 + soil * 0.04 - wet * 0.12, 0.55, 0.99);
      rough[y * RW + x] = r * 255;
    }
  }
  writePNG('meadow_rough.png', RW, RH, rough, 1);
}

/* ============================================================
   DIRT ROAD
   ============================================================ */
function bakeDirt() {
  const W = 1024, H = 1024;
  console.log('dirt ' + W + 'x' + H);
  const alb = new Float32Array(W * H * 3);
  const height = new Float32Array(W * H);
  const rnd = mulberry32(0x91f3a1);
  for (let y = 0; y < H; y++) {
    const v = y / H;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const base = fbm(u, v, 4, 5, 701);
      const fine = fbm(u, v, 3, 38, 809);
      const grit = fbm(u, v, 2, 140, 907);
      let r = 0.42 + base * 0.13, g = 0.34 + base * 0.10, b = 0.24 + base * 0.08;
      let h = base * 0.5 + fine * 0.34 + grit * 0.16;
      for (const c of [0.30, 0.70]) {
        const d = (u - c) / 0.045;
        const rut = Math.exp(-d * d);
        r = mix(r, 0.26, rut * 0.38); g = mix(g, 0.21, rut * 0.38); b = mix(b, 0.15, rut * 0.38);
        h -= rut * 0.28;
      }
      /* double wheel tracks read as shallow compaction */
      for (const c of [0.23, 0.37, 0.63, 0.77]) {
        const d = (u - c) / 0.014;
        const rut = Math.exp(-d * d);
        h -= rut * 0.10;
        r = mix(r, 0.32, rut * 0.12); g = mix(g, 0.26, rut * 0.12); b = mix(b, 0.18, rut * 0.12);
      }
      const shade = 0.82 + fine * 0.30 + grit * 0.20;
      const o = (y * W + x) * 3;
      alb[o] = r * shade; alb[o + 1] = g * shade; alb[o + 2] = b * shade;
      height[y * W + x] = h;
    }
  }
  /* gravel + dark cracks */
  for (let i = 0; i < 4200; i++) {
    const cx = rnd() * W, cy = rnd() * H;
    const t = rnd();
    const c = t > 0.6 ? [0.54, 0.49, 0.40] : [0.30, 0.27, 0.22];
    stamp(alb, W, H, cx, cy, 0.7 + rnd() * 2.6, 0.7 + rnd() * 2.0, c[0], c[1], c[2], 0.5 + rnd() * 0.4, 3);
    height[Math.floor(cy) * W + Math.floor(cx)] += 0.03;
  }
  for (let i = 0; i < 30; i++) {
    let x = rnd() * W, y = rnd() * H;
    const len = 30 + rnd() * 130;
    const ang = rnd() * TAU;
    for (let k = 0; k < len; k += 2) {
      const xx = Math.floor(x + Math.cos(ang + Math.sin(k * 0.06) * 0.7) * k);
      const yy = Math.floor(y + Math.sin(ang + Math.sin(k * 0.06) * 0.7) * k);
      stamp(alb, W, H, xx, yy, 0.7, 0.7, 0.18, 0.16, 0.13, 0.30, 3);
    }
  }
  const alb8 = new Uint8Array(W * H * 3);
  for (let i = 0; i < W * H * 3; i++) alb8[i] = clamp(alb[i] * 255, 0, 255);
  writePNG('dirt_albedo.png', W, H, alb8, 3);
  writePNG('dirt_normal.png', W, H, normalMapFromHeight(height, W, H, 5.0), 3);
  const rough = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) rough[i] = clamp(0.86 + (height[i] - 0.4) * 0.18 + (i % 17) * 0.001, 0.62, 0.98) * 255;
  writePNG('dirt_rough.png', W, H, rough, 1);
}

/* ============================================================
   SKY (HDR + PNG preview) / NIGHT
   ============================================================ */
const SUN_DIR = (function () {
  const x = 0.35, y = 0.26, z = -0.90;
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
})();
const MOON_DIR = (function () {
  const x = -0.42, y = 0.46, z = 0.62;
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
})();

function bakeSky() {
  const W = 2048, H = 1024;
  console.log('sky golden ' + W + 'x' + H + ' (RGBE)');
  const rgb = new Float32Array(W * H * 3);
  const rnd = mulberry32(0xabcdef);
  for (let y = 0; y < H; y++) {
    const v = y / H;
    const phi = v * Math.PI;
    const sy = Math.cos(phi), sr = Math.sin(phi);
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const th = u * TAU;
      const dx = sr * Math.cos(th), dy = sy, dz = sr * Math.sin(th);
      const o = (y * W + x) * 3;
      let r, g, b;
      if (dy > 0.01) {
        const zen = smoothstep(-0.02, 0.82, dy);
        const gold = Math.pow(1 - clamp(dy, 0, 1), 1.55);
        r = mix(1.92, 0.09, zen);
        g = mix(1.10, 0.21, zen);
        b = mix(0.46, 0.52, zen);
        r += gold * 0.55; g += gold * 0.26; b += gold * 0.02;
        /* warm horizon haze */
        const haze = Math.pow(1 - clamp(dy, 0, 1), 5.0);
        r += haze * 0.55; g += haze * 0.25; b += haze * 0.04;
        /* layered cloud field, tileable in longitude */
        const cu = u * 2.0, cv = v;
        let c = fbm(cu, cv, 5, 4, 1201);
        c = smoothstep(0.60, 0.80, c + 0.08 * Math.sin(th * 3.0)) * smoothstep(0.02, 0.12, dy);
        const c2 = smoothstep(0.65, 0.82, fbm(cu * 2.4 + 0.31, cv * 1.7, 4, 5, 1307)) * smoothstep(0.02, 0.18, dy);
        const cloud = clamp(c * 0.80 + c2 * 0.38, 0, 1) * (1 - smoothstep(0.52, 0.62, v));
        const clR = 2.60, clG = 1.56, clB = 0.66;
        r = mix(r, clR, cloud * 0.48); g = mix(g, clG, cloud * 0.48); b = mix(b, clB, cloud * 0.48);
        /* sun disk + glow */
        const mu = dx * SUN_DIR[0] + dy * SUN_DIR[1] + dz * SUN_DIR[2];
        if (mu > 0.9993) {
          const disk = smoothstep(0.9993, 0.99975, mu);
          r = mix(r, 70.0, disk); g = mix(g, 50.0, disk); b = mix(b, 26.0, disk);
        }
        const glow = Math.pow(Math.max(mu, 0), 900) * 8.0 + Math.pow(Math.max(mu, 0), 90) * 0.80 + Math.pow(Math.max(mu, 0), 12) * 0.16;
        r += glow * 4.0; g += glow * 2.3; b += glow * 0.8;
        /* distant hill silhouette + ground lower hemisphere */
        const hline = 0.520 + 0.010 * Math.sin(th * 2.0 + 0.8) + 0.006 * Math.sin(th * 5.0 + 2.1);
        if (v > hline) {
          const d = smoothstep(hline, hline + 0.10, v);
          r = mix(1.05, 0.055, d); g = mix(0.68, 0.070, d); b = mix(0.34, 0.040, d);
        }
      } else {
        /* below horizon: dark meadow / hills for reflections */
        const d = smoothstep(0.0, -0.25, dy);
        r = mix(1.0, 0.055, d); g = mix(0.62, 0.060, d); b = mix(0.30, 0.035, d);
        const hill = fbm(u, 0.55 + v * 0.2, 3, 8, 1501);
        if (v > 0.54 && v < 0.66) { r += hill * 0.01; g += hill * 0.012; b += hill * 0.008; }
      }
      rgb[o] = r; rgb[o + 1] = g; rgb[o + 2] = b;
    }
    if ((y & 127) === 0) process.stdout.write('.');
  }
  process.stdout.write('\n');
  writeHDR('sky_golden.hdr', W, H, rgb);
  /* tone-mapped LDR fallback */
  const png = new Uint8Array(W * H * 3);
  for (let i = 0; i < W * H; i++) {
    const o = i * 3;
    png[o] = toSRGB(aces(rgb[o] * 1.0)) * 255;
    png[o + 1] = toSRGB(aces(rgb[o + 1] * 1.0)) * 255;
    png[o + 2] = toSRGB(aces(rgb[o + 2] * 1.0)) * 255;
  }
  writePNG('sky_golden.png', W, H, png, 3);

  /* night sky: 1024 x 512, RGBE for PMREM */
  const NW = 1024, NH = 512;
  console.log('sky night ' + NW + 'x' + NH);
  const nrgb = new Float32Array(NW * NH * 3);
  for (let y = 0; y < NH; y++) {
    const v = y / NH, phi = v * Math.PI;
    const sy = Math.cos(phi), sr = Math.sin(phi);
    for (let x = 0; x < NW; x++) {
      const u = x / NW, th = u * TAU;
      const dx = sr * Math.cos(th), dy = sy, dz = sr * Math.sin(th);
      const o = (y * NW + x) * 3;
      const zen = smoothstep(-0.1, 0.8, dy);
      let r = mix(0.045, 0.003, zen);
      let g = mix(0.055, 0.006, zen);
      let b = mix(0.095, 0.020, zen);
      const milky = Math.pow(Math.max(0, 1 - Math.abs(dy * 0.82 + dz * 0.57 + dx * 0.04)), 7.0);
      const dust = fbm(u, v, 4, 7, 1901) * 0.10;
      r += milky * 0.030 + dust * 0.018; g += milky * 0.034 + dust * 0.020; b += milky * 0.048 + dust * 0.030;
      /* sparse stars: quantize direction */
      if (dy > 0.01) {
        const hx = Math.floor((Math.atan2(dz, dx) / TAU + 0.5) * 2300);
        const hy = Math.floor((Math.asin(clamp(dy, -1, 1)) / Math.PI + 0.5) * 1100);
        const hs = hash2(hx, hy, 2111);
        if (hs > 0.9965) {
          const s = (hs - 0.9965) / 0.0035;
          r += s * 1.9; g += s * 1.8; b += s * 1.6;
        }
      }
      const mu = dx * MOON_DIR[0] + dy * MOON_DIR[1] + dz * MOON_DIR[2];
      if (mu > 0.9994) { r = mix(r, 1.4, smoothstep(0.9994, 0.9998, mu)); g = mix(g, 1.6, 1); b = mix(b, 1.9, 1); }
      const mg = Math.pow(Math.max(mu, 0), 600) * 0.55 + Math.pow(Math.max(mu, 0), 40) * 0.09;
      r += mg * 0.5; g += mg * 0.7; b += mg * 1.0;
      const hline = 0.520 + 0.006 * Math.sin(th * 3.0);
      if (v > hline) { const d = smoothstep(hline, hline + 0.09, v); r = mix(0.035, 0.005, d); g = mix(0.045, 0.006, d); b = mix(0.065, 0.008, d); }
      nrgb[o] = r; nrgb[o + 1] = g; nrgb[o + 2] = b;
    }
  }
  writeHDR('sky_night.hdr', NW, NH, nrgb);
}

/* ============================================================
   CLOUDS / PARTICLES / SMALL TEXTURES
   ============================================================ */
function bakeAtmosphere() {
  console.log('cloud / sun / dust / smoke');
  const CW = 1024, CH = 512;
  const cloud = new Uint8Array(CW * CH * 4);
  for (let y = 0; y < CH; y++) {
    const v = y / CH;
    for (let x = 0; x < CW; x++) {
      const u = x / CW;
      let n = fbm(u, v, 5, 5, 3011);
      n = smoothstep(0.52, 0.74, n);
      const cirrus = smoothstep(0.62, 0.80, fbm(u * 1.7, v * 0.6 + 0.2, 3, 9, 3023)) * 0.42;
      const a = clamp(n * 0.85 + cirrus, 0, 1);
      const warm = 0.78 + 0.22 * smoothstep(0.1, 0.8, v);
      const o = (y * CW + x) * 4;
      cloud[o] = 255 * warm; cloud[o + 1] = 246 * warm; cloud[o + 2] = 228 * warm;
      cloud[o + 3] = a * 255;
    }
  }
  writePNG('cloud_layer.png', CW, CH, cloud, 4);

  function radial(name, size, inner, outer, fn) {
    const data = new Uint8Array(size * size * 4);
    const c = (size - 1) / 2;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (x - c) / c, dy = (y - c) / c;
        const r = Math.hypot(dx, dy);
        const a = clamp(fn(r, dx, dy), 0, 1);
        const o = (y * size + x) * 4;
        data[o] = inner[0] * 255; data[o + 1] = inner[1] * 255; data[o + 2] = inner[2] * 255;
        data[o + 3] = a * 255;
      }
    }
    writePNG(name, size, size, data, 4);
  }
  radial('sun_glow.png', 512, [1, 0.92, 0.75], 0, function (r) {
    return Math.pow(Math.max(0, 1 - r), 3.2) * (1 + 0.25 * Math.sin(Math.atan2(r, 1) * 18));
  });
  radial('dust.png', 256, [0.72, 0.62, 0.45], 0, function (r) {
    return Math.max(0, 1 - r) * (0.45 + 0.55 * fbm(clamp(0.5 + r * 0.5, 0, 1), 0.42, 3, 7, 4001));
  });
  radial('smoke.png', 256, [0.82, 0.82, 0.82], 0, function (r) {
    return Math.max(0, 1 - r) * (0.35 + 0.65 * fbm(clamp(0.5 + r * 0.5, 0, 1), 0.5, 3, 6, 4011));
  });
}

/* ============================================================
   VEGETATION / WOOD / RIVER / SHADOWS
   ============================================================ */
function bakeVegetation() {
  console.log('birch / foliage / grass card');
  const BW = 512, BH = 1024;
  const bark = new Uint8Array(BW * BH * 3);
  const rnd = mulberry32(0x71ab);
  for (let y = 0; y < BH; y++) {
    for (let x = 0; x < BW; x++) {
      const n = fbm(x / BW, y / BH, 4, 5, 4101);
      const base = 0.82 + n * 0.14;
      const o = (y * BW + x) * 3;
      bark[o] = base * 255; bark[o + 1] = base * 252; bark[o + 2] = base * 238;
    }
  }
  for (let i = 0; i < 260; i++) {
    const cx = rnd() * BW, cy = rnd() * BH;
    const len = 8 + rnd() * 60;
    const th = 2 + rnd() * 5;
    for (let k = 0; k < len; k++) {
      const xx = Math.floor(cx + k + Math.sin(k * 0.1) * 2);
      const yy = Math.floor(cy + rnd() * 3);
      for (let j = 0; j < th; j++) {
        const px = ((xx + j) % BW + BW) % BW;
        const py = ((yy + j) % BH + BH) % BH;
        const o = (py * BW + px) * 3;
        bark[o] = 26 + rnd() * 26; bark[o + 1] = 22 + rnd() * 22; bark[o + 2] = 18 + rnd() * 18;
      }
    }
  }
  writePNG('birch_bark.png', BW, BH, bark, 3);

  const FW = 1024, FH = 1024;
  const leaves = new Uint8Array(FW * FH * 4);
  const rnd2 = mulberry32(0x8f13);
  /* branches */
  for (let i = 0; i < 28; i++) {
    const cx = rnd2() * FW, cy = rnd2() * FH;
    const ang = rnd2() * TAU, len = 60 + rnd2() * 230;
    for (let k = 0; k < len; k += 2) {
      stamp(leaves, FW, FH, cx + Math.cos(ang) * k, cy + Math.sin(ang) * k, 1.7, 1.7, 0.16, 0.12, 0.06, 0.55, 4);
    }
  }
  /* dense irregular leaf clusters */
  for (let i = 0; i < 2400; i++) {
    const cx = rnd2() * FW, cy = rnd2() * FH;
    const col = rnd2();
    const r = col > 0.55 ? 0.24 + rnd2() * 0.14 : 0.42 + rnd2() * 0.18;
    const g = col > 0.55 ? 0.38 + rnd2() * 0.20 : 0.42 + rnd2() * 0.18;
    const b = 0.06 + rnd2() * 0.08;
    const count = 10 + (rnd2() * 12 | 0);
    for (let k = 0; k < count; k++) {
      const a = rnd2() * TAU, rr = rnd2() * 34;
      stamp(leaves, FW, FH, cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 4 + rnd2() * 9, 2.5 + rnd2() * 6, r, g, b, 0.72, 4);
    }
  }
  /* irregular crown mask: kill the square card silhouette */
  for (let y = 0; y < FH; y++) {
    const ny = (y / FH - 0.5) * 2;
    for (let x = 0; x < FW; x++) {
      const nx = (x / FW - 0.5) * 2;
      const a = (x / FW) * TAU, rr = Math.hypot(nx, ny);
      const n = fbm(x / FW * 2.2, y / FH * 2.2, 3, 7, 9501);
      const edge = 0.70 + 0.16 * Math.sin(a * 3.0 + n * 5.0) + 0.06 * Math.sin(a * 7.0);
      const mask = 1 - smoothstep(edge, edge + 0.14, rr);
      const o = (y * FW + x) * 4 + 3;
      leaves[o] = leaves[o] * mask;
    }
  }
  writePNG('foliage_atlas.png', FW, FH, leaves, 4);

  const GW = 512, GH = 512;
  const grass = new Uint8Array(GW * GH * 4);
  const rnd3 = mulberry32(0x2ab1);
  for (let i = 0; i < 150; i++) {
    const baseX = rnd3() * GW, baseY = GH * (0.25 + rnd3() * 0.75);
    const h = 70 + rnd3() * 190, w = 3 + rnd3() * 8;
    const bend = (rnd3() - 0.5) * 0.7;
    const green = rnd3();
    for (let s = 0; s < 26; s++) {
      const t = s / 26;
      const px = baseX + Math.sin(t * 2.2 + bend) * h * 0.13;
      const py = baseY - t * h;
      const ww = w * (1 - t * 0.82);
      stamp(grass, GW, GH, px, py, ww, ww * 1.6, 0.18 + green * 0.16, 0.34 + green * 0.16, 0.06, 0.65, 4);
    }
  }
  writePNG('grass_tuft_card.png', GW, GH, grass, 4);
}

function bakeWoodAndProps() {
  console.log('wood / felt / wool');
  const WW = 1024, WH = 512;
  const wood = new Uint8Array(WW * WH * 3);
  const rnd = mulberry32(0x51df);
  for (let y = 0; y < WH; y++) {
    const plank = Math.floor(y / (WH / 6));
    const seed = plank * 73 + 17;
    for (let x = 0; x < WW; x++) {
      const grain = fbm(x / WW, y / WH, 4, 11, 5101 + seed);
      const line = Math.sin(y * 0.17 + grain * 15 + x * 0.008) * 0.5 + 0.5;
      const base = 0.27 + grain * 0.15 + line * 0.045;
      const o = (y * WW + x) * 3;
      wood[o] = clamp(base * 1.12, 0, 1) * 255;
      wood[o + 1] = clamp(base * 0.92, 0, 1) * 255;
      wood[o + 2] = clamp(base * 0.62, 0, 1) * 255;
    }
    for (let x = 0; x < WW; x++) {
      if (y % Math.floor(WH / 6) === 0) {
        const o = (y * WW + x) * 3;
        wood[o] = wood[o + 1] = wood[o + 2] = 45;
      }
    }
  }
  for (let i = 0; i < 18; i++) {
    const cx = rnd() * WW, cy = rnd() * WH;
    for (let k = 0; k < 4; k++) stamp(wood, WW, WH, cx + rnd() * 6, cy + rnd() * 4, 5 + rnd() * 12, 3 + rnd() * 6, 0.14, 0.10, 0.06, 0.35, 3);
  }
  writePNG('wood_plank.png', WW, WH, wood, 3);

  const F = 512;
  const felt = new Uint8Array(F * F * 3);
  for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
    const n = fbm(x / F, y / F, 3, 9, 6101);
    const v = (0.78 + n * 0.16 + Math.sin(x * 0.7 + y * 1.3) * 0.01) * 255;
    const o = (y * F + x) * 3; felt[o] = v; felt[o + 1] = v * 0.985; felt[o + 2] = v * 0.93;
  }
  writePNG('yurt_felt.png', F, F, felt, 3);

  const wool = new Uint8Array(F * F * 3);
  for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
    const n = fbm(x / F, y / F, 4, 18, 7101);
    const v = (0.72 + n * 0.23) * 255;
    const o = (y * F + x) * 3; wool[o] = v; wool[o + 1] = v * 0.98; wool[o + 2] = v * 0.94;
  }
  writePNG('wool.png', F, F, wool, 3);
}

function bakeRiverAndShadows() {
  console.log('river / contact / cloud shadow / edge fade');
  const RW = 1024, RH = 1024;
  const h = new Float32Array(RW * RH);
  for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) {
    const u = x / RW, v = y / RH;
    const a = fbm(u, v, 4, 7, 8101);
    const b = fbm(u + 0.31, v + 0.17, 3, 19, 8111);
    h[y * RW + x] = a * 0.62 + b * 0.30 + fbm(u * 2.0, v * 2.0, 3, 23, 8123) * 0.08;
  }
  writePNG('river_normal.png', RW, RH, normalMapFromHeight(h, RW, RH, 3.2), 3);

  const CW = 512, CH = 256;
  const contact = new Uint8Array(CW * CH * 4);
  for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
    const nx = (x / CW - 0.5) * 2, ny = (y / CH - 0.5) * 2;
    const d = Math.hypot(nx / 0.92, ny / 0.55);
    const a = clamp(1 - smoothstep(0.1, 1.0, d), 0, 1) * (0.50 + 0.20 * (1 - Math.abs(nx)));
    const o = (y * CW + x) * 4;
    contact[o] = 15; contact[o + 1] = 12; contact[o + 2] = 8; contact[o + 3] = a * 255;
  }
  writePNG('contact_shadow.png', CW, CH, contact, 4);

  const S = 512;
  const shadow = new Uint8Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const n = fbm(x / S, y / S, 4, 5, 9101);
    shadow[y * S + x] = clamp(smoothstep(0.50, 0.72, n) * 255, 0, 255);
  }
  writePNG('cloud_shadow.png', S, S, shadow, 1);

  const EW = 64, EH = 256;
  const fade = new Uint8Array(EW * EH);
  for (let y = 0; y < EH; y++) for (let x = 0; x < EW; x++) {
    fade[y * EW + x] = clamp(1 - smoothstep(0.1, 0.95, x / EW), 0, 1) * 255;
  }
  writePNG('dirt_edge_fade.png', EW, EH, fade, 1);
}

/* ============================================================
   GRASS BLADE GEOMETRY
   ============================================================ */
function bakeGrass() {
  console.log('grass_blades.json');
  const rnd = mulberry32(0x3c1d);
  const variants = [];
  function rounded(v) { return Math.round(v * 1000) / 1000; }
  for (let v = 0; v < 3; v++) {
    const pos = [], nor = [], uv = [], idx = [];
    const blades = 7;
    for (let b = 0; b < blades; b++) {
      const baseX = (rnd() - 0.5) * 0.40;
      const baseZ = (rnd() - 0.5) * 0.40;
      const yaw = rnd() * TAU;
      const height = 0.11 + rnd() * 0.20;
      const width = 0.0045 + rnd() * 0.0050;
      const bend = (rnd() - 0.5) * 0.34;
      const segs = 3;
      const start = pos.length / 3;
      for (let s = 0; s <= segs; s++) {
        const t = s / segs;
        const y = t * height;
        const sideX = Math.cos(yaw), sideZ = -Math.sin(yaw);
        const curve = Math.sin(t * Math.PI * 0.8) * bend;
        const cx = baseX + curve * 0.35;
        const cz = baseZ + curve * 0.18;
        const w = width * (1 - t * 0.88);
        for (const side of [-1, 1]) {
          pos.push(rounded(cx + sideX * side * w), rounded(y), rounded(cz + sideZ * side * w));
          nor.push(rounded(-Math.sin(yaw)), 0.15, rounded(Math.cos(yaw)));
          uv.push(side < 0 ? 0 : 1, rounded(t));
        }
        if (s < segs) {
          const a = start + s * 2;
          idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
        }
      }
    }
    variants.push({ positions: pos, normals: nor, uvs: uv, indices: idx });
  }
  const out = { segments: 3, bladeCount: 7, variants: variants };
  fs.writeFileSync(path.join(OUT, 'grass_blades.json'), JSON.stringify(out));
  const size = fs.statSync(path.join(OUT, 'grass_blades.json')).size;
  console.log('  grass_blades.json         ' + (size / 1024).toFixed(1) + ' KB');
}

/* ============================================================
   MAIN
   ============================================================ */
const argv = process.argv.slice(2);
let only = '';
for (let i = 0; i < argv.length; i++) if (argv[i] === '--only') only = argv[i + 1] || '';
const t0 = Date.now();
try {
  if (!only || only === 'sky') bakeSky();
  if (!only || only === 'meadow') bakeMeadow();
  if (!only || only === 'dirt') bakeDirt();
  if (!only || only === 'atmosphere') bakeAtmosphere();
  if (!only || only === 'props') { bakeVegetation(); bakeWoodAndProps(); bakeRiverAndShadows(); }
  if (!only || only === 'grass') bakeGrass();
  console.log('done in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's -> ' + OUT);
} catch (e) {
  console.error('BAKE FAILED', e && e.stack || e);
  process.exit(1);
}
