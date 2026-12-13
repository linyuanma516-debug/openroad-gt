/* ============================================================
   Hulunbuir GT · perf.js
   rAF-timestamp adaptive quality controller. No timers, no frame cap.
   Fixed degradation order: pixels -> geometry -> post.
   ============================================================ */
(function () {
'use strict';

const OR = window.OR = window.OR || {};

const TARGET_FPS_MOBILE = 90;
const TARGET_FPS_DESKTOP = 120;
const MIN_SCALE = 0.75;
const UPGRADE_HYSTERESIS = 240;   /* stable frames before one upgrade step */
const DEGRADE_FRAMES = 45;        /* consecutive over-budget frames before one degrade step */
const MAX_LEVEL = 13;

function isMobileUA() {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
}

class PerfController {
  constructor(opts) {
    this.opts = opts || {};
    this.mobile = this.opts.isMobile !== undefined ? !!this.opts.isMobile : isMobileUA();
    this.deviceTarget = this.mobile ? TARGET_FPS_MOBILE : TARGET_FPS_DESKTOP;
    this.refresh = 60;
    this.target = Math.min(this.deviceTarget, this.refresh);
    this.level = 0;
    this.scale = 1;
    this.ema = 0;
    this.lastTs = 0;
    this.frames = 0;
    this.over = 0;
    this.stable = 0;
    this.skip = 0;
    this.debugOn = false;
    this.debugDiv = null;
    this.debugLast = 0;
    this.ring = new Float32Array(180);
    this.ringPos = 0;
    this.ringCount = 0;
    this.detectCounter = 0;
    this.forcedFps = 0;
    this.qualityIdx = 2;

    try {
      const q = new URLSearchParams(location.search);
      this.debugOn = q.get('perf') === '1';
      const f = parseInt(q.get('fps') || '', 10);
      if (f === 60 || f === 90 || f === 120) this.forcedFps = f;
    } catch (e) {}

    if (this.debugOn) this.createOverlay();
    this.applyLevel(0, true);
  }

  createOverlay() {
    const d = document.createElement('div');
    d.id = 'perfOverlay';
    d.style.cssText = 'position:fixed;top:56px;right:8px;z-index:9999;pointer-events:none;' +
      'background:rgba(4,8,10,.72);color:#cfe9e2;font:10px/1.45 ui-monospace,Menlo,Consolas,monospace;' +
      'padding:6px 8px;border:1px solid rgba(180,220,210,.18);border-radius:6px;white-space:pre;text-shadow:none;' +
      'letter-spacing:.2px;max-width:48vw;';
    d.textContent = 'perf: booting';
    document.body.appendChild(d);
    this.debugDiv = d;
  }

  scaleForLevel(level) {
    if (level <= 0) return 1.0;
    if (level === 1) return 0.92;
    if (level === 2) return 0.85;
    if (level === 3) return 0.78;
    return MIN_SCALE;
  }

  applyLevel(level, force) {
    level = Math.max(0, Math.min(MAX_LEVEL, level | 0));
    if (!force && level === this.level) return;
    this.level = level;
    const scale = this.scaleForLevel(level);
    const scaleChanged = Math.abs(scale - this.scale) > 1e-4;
    this.scale = scale;
    if (scaleChanged || force) {
      if (this.opts.applyScale) this.opts.applyScale(scale);
    }
    if (this.opts.applyGeometry) this.opts.applyGeometry(level);
    if (this.opts.applyPost) this.opts.applyPost(level);
    this.skip = 24;
  }

  setQuality(qIdx) {
    this.qualityIdx = qIdx;
    this.ema = 0;
    this.over = 0;
    this.stable = 0;
    this.applyLevel(0, true);
  }

  detectRefresh() {
    if (this.forcedFps) {
      this.refresh = this.forcedFps;
      this.target = Math.min(this.deviceTarget, this.forcedFps);
      return;
    }
    if (this.ringCount < 60) return;
    let fast120 = 0, fast90 = 0;
    for (let i = 0; i < this.ringCount; i++) {
      const v = this.ring[i];
      if (v < 0.0095) fast120++;
      if (v < 0.0135) fast90++;
    }
    let r = 60;
    if (fast120 > this.ringCount * 0.55) r = 120;
    else if (fast90 > this.ringCount * 0.55) r = 90;
    if (r > this.refresh) {
      this.refresh = r;
      this.target = Math.min(this.deviceTarget, r);
    }
  }

  sample(ts) {
    if (!this.lastTs) {
      this.lastTs = ts;
      return;
    }
    const dt = (ts - this.lastTs) / 1000;
    this.lastTs = ts;
    if (!(dt > 0.0005) || dt > 0.25) return;

    if (this.skip > 0) { this.skip--; return; }

    if (dt < 0.05) {
      this.ring[this.ringPos] = dt;
      this.ringPos = (this.ringPos + 1) % this.ring.length;
      if (this.ringCount < this.ring.length) this.ringCount++;
    }
    this.frames++;
    this.detectCounter++;
    if (this.detectCounter >= 60) {
      this.detectCounter = 0;
      this.detectRefresh();
    }

    if (!this.ema) this.ema = dt;
    else this.ema = this.ema * 0.90 + dt * 0.10;

    const budget = 1000 / this.target;
    const frameMs = this.ema * 1000;
    if (frameMs > budget * 1.08) {
      this.over++;
      this.stable = 0;
      if (this.over >= DEGRADE_FRAMES && this.level < MAX_LEVEL) {
        this.over = 0;
        this.applyLevel(this.level + 1, false);
      }
    } else if (frameMs < budget * 0.82) {
      this.stable++;
      this.over = 0;
      if (this.stable >= UPGRADE_HYSTERESIS && this.level > 0) {
        this.stable = 0;
        this.applyLevel(this.level - 1, false);
      }
    } else {
      this.over = 0;
      this.stable = 0;
    }

    if (this.debugOn) this.updateDebug(ts);
  }

  updateDebug(ts) {
    if (!this.debugDiv || ts - this.debugLast < 250) return;
    this.debugLast = ts;
    const info = this.opts.getDebug ? this.opts.getDebug() : null;
    const fps = this.ema > 0 ? (1 / this.ema).toFixed(1) : '--';
    const pass = info && info.passes ? info.passes : '--';
    const buf = info ? ('C ' + info.rw + 'x' + info.rh + '  R ' + info.rendererW + 'x' + info.rendererH + '  pr' + Number(info.pr).toFixed(2)) : '--';
    const hdr = info ? (info.hdr ? 'HDR' : 'LDR') : '--';
    this.debugDiv.textContent =
      'FPS ' + fps + '  avg ' + (this.ema * 1000).toFixed(2) + 'ms\n' +
      'target ' + this.target + '  refresh ' + this.refresh + '  ' + hdr + '\n' +
      'tier ' + this.level + '/13  scale ' + this.scale.toFixed(2) + '\n' +
      'buf ' + buf + '\n' +
      'pass ' + pass + (info && info.extra ? '\n' + info.extra : '');
  }

  state() {
    return { fps: this.ema > 0 ? 1 / this.ema : 0, ema: this.ema, target: this.target, refresh: this.refresh, level: this.level, scale: this.scale };
  }
}

OR.Perf = {
  create: function (opts) { return new PerfController(opts); },
  Controller: PerfController,
  TARGET_FPS_MOBILE: TARGET_FPS_MOBILE,
  TARGET_FPS_DESKTOP: TARGET_FPS_DESKTOP,
  MIN_SCALE: MIN_SCALE,
  UPGRADE_HYSTERESIS: UPGRADE_HYSTERESIS,
  DEGRADE_FRAMES: DEGRADE_FRAMES,
  MAX_LEVEL: MAX_LEVEL
};
})();
