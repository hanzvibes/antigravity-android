(function(){
/**
 * patches/prism-vial/vial-core.js - Obsidian Prism physical water-vial renderer (WebGL2 + 2D fallback, context-loss swap).
 *
 * VENDORED VERBATIM, UNMODIFIED, from RMvdesi/obsidian-prism
 * vial-core.js @ bf64fdc (v1.0.9-beta.2), GPL-3.0-only.
 * Vendored 2026-12-01 (slice C). Original file header + license intact
 * below; only this fork provenance header was added above the original
 * content. See NOTICE-PRISM.md for attribution and the fork-side
 * adaptations (local-estimate data source, fork adapter gating).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.__agVialCore = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const WAVE_NODES = 24, TUBE_X = 34, TUBE_OUT_R = 21.6, TUBE_IN_R = 19.6, LIP_Y = 18.5;
  const TOP_OUT = 18.5, TOP_IN = 20.5, RC_TOP_OUT = 14.5, RC_TOP_IN = 12.5, HEM_Y = 175.0;
  const FLOOR_OUT = 198.0, FLOOR_IN = 195.0, RC_OUT = 14.5, RC_IN = 12.5;
  const FIXED_DT = 1 / 120, MAX_FRAME_DT = 0.05, MAX_SUBSTEPS = 8, GRAVITY = 460.0, SETTLE_MIN_AGE_SEC = 1.1;

  const clampFillVal = (v) => Math.max(0.06, Math.min(0.95, Number.isFinite(+v) ? +v : 0.46));

  function createWaterVialPhysics(initialOptions = {}) {
    const waveH = new Float32Array(WAVE_NODES), waveV = new Float32Array(WAVE_NODES);
    let fill = clampFillVal(initialOptions.fill ?? 0.46), targetFill = fill, streaming = initialOptions.streaming !== false;
    let tiltAngle = 0, tiltVel = 0, wetLeft = 0, wetRight = 0;
    let pendantProgress = 0, dropCooldown = 0, streamClock = 0, dustCooldown = 0.42, accumulator = 0, tiltAcc = 0;
    const fallingDrops = [], bubbles = [], dropPool = [], bubblePool = [];

    const getSurfaceYNormalized = () => 1 - fill;

    const getSurfacePixelY = () => (HEM_Y + 14) - fill * ((HEM_Y + 14) - (LIP_Y + 8));
    const sampleWaveAt = (nx) => {
      const t = Math.max(0, Math.min(1, (nx + 1) * 0.5)) * (WAVE_NODES - 1), i0 = Math.min(WAVE_NODES - 2, Math.floor(t)), f = t - i0;
      return waveH[i0] * (1 - f) + waveH[i0 + 1] * f;
    };
    const localSurfaceY = (xPx) => getSurfacePixelY() + Math.tan(tiltAngle) * xPx + sampleWaveAt(xPx / TUBE_IN_R);
    const boreHalfWidthAt = (yPx) => {
      if (yPx <= TOP_IN || yPx >= FLOOR_IN) return 0;
      const cyTop = TOP_IN + RC_TOP_IN;
      if (yPx < cyTop) { const dt = cyTop - yPx; return TUBE_IN_R - RC_TOP_IN + Math.sqrt(Math.max(0, RC_TOP_IN * RC_TOP_IN - dt * dt)); }
      const db = yPx - (FLOOR_IN - RC_IN);
      return db <= 0 ? TUBE_IN_R : db >= RC_IN ? TUBE_IN_R - RC_IN : TUBE_IN_R - RC_IN + Math.sqrt(Math.max(0, RC_IN * RC_IN - db * db));
    };
    const spawnSplashBubbles = (normX, count, gentle = false) => {
      const surfY = getSurfacePixelY();
      for (let i = 0; i < count; i++) {
        if (bubbles.length >= 10) bubblePool.push(bubbles.shift());
        const b = bubblePool.pop() || {}, jx = (Math.random() - 0.5) * 8.0;
        b.y = gentle ? Math.min(HEM_Y + 10, Math.max(surfY + 14, FLOOR_IN - 12 - Math.random() * 18)) : Math.min(HEM_Y + 11, surfY + 5 + Math.random() * 14);
        b.r = gentle ? 0.95 + Math.random() * 0.65 : 1.3 + Math.random() * 1.45;
        const maxX = Math.max(2, boreHalfWidthAt(b.y) - b.r - 1.2);
        b.x = Math.max(-maxX, Math.min(maxX, normX * (TUBE_IN_R - 4) + jx));
        b.vx = (Math.random() - 0.5) * (gentle ? 3.5 : 9.0); b.vy = gentle ? -(14 + Math.random() * 9) : -(22 + Math.random() * 24);
        b.phase = Math.random() * Math.PI * 2; b.aspect = 1.0; b.alpha = gentle ? 0.72 : 0.92; b.gentle = gentle;
        bubbles.push(b);
      }
    };
    const injectWaveRange = (cN, wN, aV) => {
      const idxF = Math.max(0, Math.min(WAVE_NODES - 1, ((cN + 1) * 0.5) * (WAVE_NODES - 1)));
      for (let i = 0; i < WAVE_NODES; i++) {
        const d = Math.abs(i - idxF);
        if (d <= wN) waveV[i] = Math.max(-65, Math.min(65, waveV[i] + aV * 0.5 * (1 + Math.cos((d / Math.max(1, wN)) * Math.PI))));
      }
    };
    const injectSlosh = (impulse = 1.6) => {
      const s = Math.max(-3.8, Math.min(3.8, Number(impulse) || 0));
      tiltVel += s * 1.85;
      for (let i = 0; i < WAVE_NODES; i++) { const nm = (i / (WAVE_NODES - 1)) * 2 - 1; waveV[i] += nm * s * 18.0 + Math.sin(nm * 4.2) * Math.abs(s) * 4.2; }
      if (Math.abs(s) > 0.85) spawnSplashBubbles(s > 0 ? 0.25 : -0.25, 2, false);
    };

    const injectTilt = (angleOrImpulse = 0.18) => {
      const s = Math.max(-1.6, Math.min(1.6, Number(angleOrImpulse) || 0));
      tiltAngle = Math.max(-0.48, Math.min(0.48, tiltAngle + s * 0.45)); tiltVel += s * 2.2;
      for (let i = 0; i < WAVE_NODES; i++) waveV[i] += ((i / (WAVE_NODES - 1)) * 2 - 1) * s * 12.0;
    };
    const injectFingerPoke = (normX = 0, normY = 0.5, vx = 0, vy = 0) => {
      const nx = Math.max(-1, Math.min(1, normX)), pushX = Math.max(-2.6, Math.min(2.6, vx * 0.14));
      if (Math.abs(normY - getSurfaceYNormalized()) < 0.22) {
        injectWaveRange(nx, 4.5, -24 + vy * 1.4); tiltVel += pushX * 0.62;
        if (nx < -0.35) wetLeft = Math.min(0.42, wetLeft + 0.16);
        if (nx > 0.35) wetRight = Math.min(0.42, wetRight + 0.16);
        spawnSplashBubbles(nx * 0.7, 2, false);
      } else { injectWaveRange(nx, 3.2, -11.5); tiltVel += (pushX !== 0 ? pushX : nx * 0.4) * 0.44; }
    };
    const spawnDropletNow = () => {
      if (fallingDrops.length >= 4) return;
      pendantProgress = 0; dropCooldown = 0.72;
      const d = dropPool.pop() || {};
      d.x = (Math.random() - 0.5) * 1.8; d.y = LIP_Y + 5.0; d.vx = 0; d.vy = 38.0; d.r = 2.55;
      fallingDrops.push(d);
    };
    const computeEnergy = () => { let e = 0; for (let i = 0; i < WAVE_NODES; i++) e += Math.abs(waveH[i]) + Math.abs(waveV[i]) * 0.05; return e; };

    const subStep = (dt) => {
      const diffFill = targetFill - fill;
      if (Math.abs(diffFill) < 0.00018) {
        fill = targetFill;
      } else {
        fill += diffFill * Math.min(1, dt * 6.0);
      }

      // 1. 精密水平仪高阻尼重力摆
      const omegaT = 7.2;
      const zetaT = 0.40;
      let streamTorque = 0;
      if (streaming) {
        streamClock += dt;
        streamTorque = Math.sin(streamClock * 1.55) * 0.22 + Math.sin(streamClock * 2.7 + 1.1) * 0.09;
      }
      const accT = -2 * zetaT * omegaT * tiltVel - omegaT * omegaT * tiltAngle + streamTorque;
      tiltAcc = accT;
      tiltVel += accT * dt;
      tiltAngle = Math.max(-0.48, Math.min(0.48, tiltAngle + tiltVel * dt));
      if (!streaming && Math.abs(tiltAngle) < 0.00035 && Math.abs(tiltVel) < 0.0012) {
        tiltAngle = 0;
        tiltVel = 0;
        tiltAcc = 0;
      }
      const sinT = Math.sin(tiltAngle);
      const cosT = Math.cos(tiltAngle);

      if (tiltAngle < -0.11) wetLeft = Math.max(wetLeft, Math.min(0.42, (-tiltAngle - 0.08) * 1.15));
      if (tiltAngle > 0.11) wetRight = Math.max(wetRight, Math.min(0.42, (tiltAngle - 0.08) * 1.15));

      // 2. 24 节点 1D 阻尼浅水波
      const c2 = 380.0;
      const damp = 2.65;
      const restore = 26.0;
      const tiltPump = -tiltAcc * 0.30;
      for (let i = 0; i < WAVE_NODES; i++) {
        const hL = i > 0 ? waveH[i - 1] : waveH[0];
        const hR = i < WAVE_NODES - 1 ? waveH[i + 1] : waveH[WAVE_NODES - 1];
        const lap = hL + hR - 2 * waveH[i];
        const norm = (i / (WAVE_NODES - 1)) * 2 - 1;
        const acc = c2 * lap - damp * waveV[i] - restore * waveH[i] + tiltPump * norm;
        waveV[i] += acc * dt;
      }
      let sumH = 0;
      for (let i = 0; i < WAVE_NODES; i++) {
        waveH[i] = Math.max(-10, Math.min(10, waveH[i] + waveV[i] * dt));
        sumH += waveH[i];
      }
      const meanFix = (sumH / WAVE_NODES) * 0.025;
      let restEnergy = 0;
      for (let i = 0; i < WAVE_NODES; i++) {
        waveH[i] -= meanFix;
        restEnergy += Math.abs(waveH[i]) + Math.abs(waveV[i]) * 0.05;
      }
      if (!streaming && tiltAngle === 0 && tiltVel === 0 && restEnergy < 0.05) {
        waveH.fill(0);
        waveV.fill(0);
      }

      const runL = -waveH[0] - 1.2;
      const runR = -waveH[WAVE_NODES - 1] - 1.2;
      if (runL > 0) wetLeft = Math.max(wetLeft, Math.min(0.42, runL * 0.035));
      if (runR > 0) wetRight = Math.max(wetRight, Math.min(0.42, runR * 0.035));
      wetLeft = Math.max(0, wetLeft - dt * 0.14);
      wetRight = Math.max(0, wetRight - dt * 0.14);

      // 3. 流式微粒与下坠液滴/微泡物理
      pendantProgress = Math.max(0, pendantProgress - dt * 2.0);
      if (dropCooldown > 0) dropCooldown = Math.max(0, dropCooldown - dt);
      if (streaming && fill > 0.14 && !fallingDrops.length) {
        dustCooldown -= dt;
        if (dustCooldown <= 0 && bubbles.length < 4) { dustCooldown = 0.62 + Math.random() * 0.45; spawnSplashBubbles((Math.random() - 0.5) * 1.1, 1, true); }
      }
      for (let i = fallingDrops.length - 1; i >= 0; i--) {
        const d = fallingDrops[i];
        d.vx += -GRAVITY * sinT * dt; d.vy += GRAVITY * cosT * dt; d.x += d.vx * dt; d.y += d.vy * dt;
        const limD = Math.max(0, boreHalfWidthAt(d.y) - d.r - 0.6);
        if (d.x < -limD) { d.x = -limD; d.vx = Math.abs(d.vx) * 0.12; wetLeft = Math.max(wetLeft, 0.12); }
        else if (d.x > limD) { d.x = limD; d.vx = -Math.abs(d.vx) * 0.12; wetRight = Math.max(wetRight, 0.12); }
        if (d.y >= localSurfaceY(d.x) - 1.5) {
          const nx = d.x / TUBE_IN_R; injectWaveRange(nx, 4.2, -32.0); spawnSplashBubbles(nx, 3, false);
          dropPool.push(d); fallingDrops.splice(i, 1);
        }
      }
      for (let i = bubbles.length - 1; i >= 0; i--) {
        const b = bubbles[i];
        b.phase += dt * (b.gentle ? 3.8 : 5.8 + 2.0 / b.r);
        const rise = b.gentle ? 16 + b.r * 5 : 25 + b.r * 8, relax = Math.min(1, dt * 3.0);
        b.vx += (sinT * rise - b.vx) * relax; b.vy += (-cosT * rise - b.vy) * relax;
        const wob = Math.sin(b.phase) * (b.gentle ? 3.2 : 5.6 + b.r * 2.2);
        b.x += (b.vx + cosT * wob) * dt; b.y += (b.vy + sinT * wob) * dt;
        b.aspect = 1 + (b.gentle ? 0.10 : 0.18) * Math.sin(b.phase * 2 + 0.6);
        const limB = Math.max(0, boreHalfWidthAt(b.y) - b.r - 1.0);
        b.x = Math.max(-limB, Math.min(limB, b.x)); b.y = Math.min(HEM_Y + 11, b.y);
        if (b.y <= localSurfaceY(b.x) + 2.5) { injectWaveRange(b.x / TUBE_IN_R, 2.0, b.gentle ? -0.6 : -4.4); bubblePool.push(b); bubbles.splice(i, 1); }
      }
    };

    const step = (dtRaw) => {
      accumulator += Math.max(0.001, Math.min(MAX_FRAME_DT, Number(dtRaw || 0.016)));
      let n = 0;
      while (accumulator >= FIXED_DT && n < MAX_SUBSTEPS) { subStep(FIXED_DT); accumulator -= FIXED_DT; n++; }
      if (n >= MAX_SUBSTEPS) accumulator = 0;
    };
    const isSettled = () => !streaming && !fallingDrops.length && !bubbles.length && Math.abs(targetFill - fill) < 0.001 && Math.abs(tiltAngle) < 0.005 && Math.abs(tiltVel) < 0.015 && computeEnergy() < 0.24 && wetLeft < 0.06 && wetRight < 0.06;
    const readSnapshotInto = (out) => Object.assign(out, { fill, targetFill, fillError: Math.abs(targetFill - fill), tiltAngle, tiltVel, waveEnergy: computeEnergy(), pendantSize: pendantProgress, fallingCount: fallingDrops.length, bubbleCount: bubbles.length, wetLeft, wetRight, streaming });
    const getSnapshot = () => { const s = readSnapshotInto({}); s.waveEnergy = Number(s.waveEnergy.toFixed(3)); return s; };
    return {
      waveH, fallingDrops, bubbles, readSnapshotInto,
      setTargetFill(next) { targetFill = clampFillVal(next ?? 0.46); },
      snapFillNow(next) { targetFill = fill = clampFillVal(next ?? targetFill); },
      setStreaming(on) { streaming = Boolean(on); },
      injectSlosh, injectTilt, injectFingerPoke, spawnDropletNow, getSurfacePixelY, isSettled, step, getSnapshot,
    };
  }

  // ── WebGL2 Antigravity Prism 512K 光学水试管 Shader（深空电离 + 白昼高硼硅晴空蓝实验室玻璃） ──
  const VERT_SRC = `#version 300 es
    precision highp float;
    in vec2 a_pos;
    out highp vec2 v_uv;
    void main() {
      v_uv = a_pos * 0.5 + 0.5;
      gl_Position = vec4(a_pos, 0.0, 1.0);
    }
  `;

  const FRAG_SRC = `#version 300 es
    precision mediump float;
    in highp vec2 v_uv;
    out vec4 outColor;

    uniform highp vec2 u_res;
    uniform highp float u_time;
    uniform float u_dark;
    uniform float u_fill;
    uniform float u_tilt;
    uniform vec3 u_tiltTrig;
    uniform vec3 u_tint;
    uniform float u_camp;
    uniform float u_accent;
    uniform float u_critical;
    uniform float u_pendant;
    uniform float u_wetL;
    uniform float u_wetR;
    uniform float u_hoverSlice;
    uniform sampler2D u_waveTex;
    uniform sampler2D u_scaleTex;
    uniform vec4 u_drops[4];
    uniform vec4 u_bubbles[8];
    uniform vec2 u_bubShape[8];
    uniform vec3 u_ratios;

    const highp float CX = 34.0;
    const highp float R_OUT = 21.6;
    const highp float R_IN = 19.6;
    const highp float TOP_OUT = 18.5;
    const highp float TOP_IN = 20.5;
    const highp float LIP_Y = 18.5;
    const highp float HEM_Y = 175.0;
    const highp float FLOOR_OUT = 198.0;
    const highp float FLOOR_IN = 195.0;
    const highp float RC_OUT = 14.5;
    const highp float RC_IN = 12.5;
    const highp float H_BOX_OUT = 89.75;
    const highp float Y_MID_OUT = 108.25;
    const highp float H_BOX_IN = 87.25;
    const highp float Y_MID_IN = 107.75;

    const vec3 ION_DEEP = vec3(0.059, 0.090, 0.227);
    const vec3 ION_SYS = vec3(0.106, 0.286, 0.698);
    const vec3 ION_CONV = vec3(0.192, 0.525, 1.000);
    const vec3 ION_TOOL = vec3(0.361, 0.776, 0.988);
    const vec3 ION_HAZE = vec3(0.690, 0.875, 1.000);

    const vec3 DAY_AIR = vec3(0.880, 0.920, 0.980);
    const vec3 DAY_RIM_REF = vec3(0.118, 0.251, 0.686);
    const vec3 DAY_ROYAL = vec3(0.114, 0.306, 0.847);
    const vec3 DAY_COBALT = vec3(0.145, 0.388, 0.922);
    const vec3 DAY_SKY = vec3(0.008, 0.518, 0.780);
    const vec3 DAY_CROWN = vec3(0.055, 0.600, 0.885);
    const vec3 DAY_MENISCUS = vec3(0.016, 0.275, 0.635);
    const vec3 DAY_VIOLET = vec3(0.486, 0.227, 0.929);
    const vec3 DAY_AMBER_RED = vec3(0.918, 0.345, 0.047);

    // 阵营色偏参考常量 & 深色临界态琥珀熔金色阶
    const vec3 CLD_CONV = vec3(0.820, 0.490, 0.280);
    const vec3 CAMP_INDIGO = vec3(0.165, 0.275, 0.725);
    const vec3 CAMP_ASTRAL = vec3(0.395, 0.545, 0.980);
    const vec3 CRIT_DEEP = vec3(0.360, 0.145, 0.035);
    const vec3 CRIT_SYS = vec3(0.740, 0.330, 0.075);
    const vec3 CRIT_CONV = vec3(0.945, 0.600, 0.070);
    const vec3 CRIT_TOOL = vec3(0.995, 0.835, 0.310);

    void layerOver(inout vec3 col, inout float alpha, vec3 srcCol, float srcA) {
      float a = clamp(srcA, 0.0, 1.0);
      if (a <= 1e-4) return;
      float outA = a + alpha * (1.0 - a);
      col = (srcCol * a + col * alpha * (1.0 - a)) / max(outA, 1e-4);
      alpha = outA;
    }

    highp float roundedBoxSdf(highp vec2 p, highp vec2 halfExt, highp float r) {
      highp vec2 d = abs(p) - (halfExt - vec2(r));
      return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
    }

    float waveAt(int idx) {
      vec2 rg = texelFetch(u_waveTex, ivec2(idx, 0), 0).rg;
      return (rg.r * 65280.0 + rg.g * 255.0) * (32.0 / 65535.0) - 16.0;
    }

    float sampleWave(float uNorm) {
      float t = clamp((uNorm + 1.0) * 0.5, 0.0, 1.0) * 23.0;
      int i1 = int(clamp(floor(t), 0.0, 22.0));
      float f = t - float(i1);
      float f2 = f * f;
      float p0 = waveAt(max(i1 - 1, 0));
      float p1 = waveAt(i1);
      float p2 = waveAt(i1 + 1);
      float p3 = waveAt(min(i1 + 2, 23));
      return 0.5 * (2.0 * p1 + (-p0 + p2) * f + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * f2 + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * f2 * f);
    }

    float fastAsin(float x) {
      float a = abs(x);
      float r = 1.5707963 - sqrt(max(0.0, 1.0 - a)) * (1.5707288 + a * (-0.2121144 + a * (0.0742610 - 0.0187293 * a)));
      return x < 0.0 ? -r : r;
    }

    float hash12(highp vec2 p) {
      highp vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    float vNoise(highp vec2 p) {
      highp vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
                 mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
    }

    float fbm3(highp vec2 p) {
      float v = 0.0;
      float a = 0.5;
      for (int i = 0; i < 3; i++) {
        v += a * vNoise(p);
        p = p * 2.04 + vec2(11.3, 7.9);
        a *= 0.5;
      }
      return v;
    }

    highp float capsuleHalfWidth(highp float yPx, highp float topY, highp float botY, highp float rSide, highp float rc) {
      if (yPx < topY || yPx > botY) return 0.0;
      highp float cyT = topY + rc;
      if (yPx < cyT) {
        highp float dt = cyT - yPx;
        return rSide - rc + sqrt(max(0.0, rc * rc - dt * dt));
      }
      highp float cyB = botY - rc;
      if (yPx > cyB) {
        highp float db = yPx - cyB;
        return rSide - rc + sqrt(max(0.0, rc * rc - db * db));
      }
      return rSide;
    }

    vec3 evalHorizonSpectrum(float hFrac) {
      float h = clamp(hFrac, 0.0, 1.0);
      if (u_dark > 0.5) {
        vec3 crit = mix(CRIT_DEEP, CRIT_SYS, smoothstep(0.0, 0.36, h));
        crit = mix(crit, CRIT_CONV, smoothstep(0.30, 0.76, h));
        crit = mix(crit, CRIT_TOOL, smoothstep(0.68, 1.00, h));
        if (u_accent > 2.5) {
          vec3 monoSea = mix(vec3(0.110, 0.115, 0.128), vec3(0.310, 0.320, 0.345), smoothstep(0.0, 0.40, h));
          monoSea = mix(monoSea, vec3(0.580, 0.595, 0.625), smoothstep(0.34, 0.78, h));
          monoSea = mix(monoSea, vec3(0.865, 0.875, 0.895), smoothstep(0.70, 1.00, h));
          return mix(monoSea, crit, u_critical);
        }
        if (u_accent > 1.5) {
          vec3 ambSea = mix(vec3(0.215, 0.095, 0.025), vec3(0.580, 0.270, 0.055), smoothstep(0.0, 0.40, h));
          ambSea = mix(ambSea, vec3(0.851, 0.467, 0.024), smoothstep(0.34, 0.78, h));
          ambSea = mix(ambSea, vec3(0.984, 0.749, 0.141), smoothstep(0.70, 1.00, h));
          return mix(ambSea, crit, u_critical);
        }
        if (u_accent > 0.5) {
          vec3 irisSea = mix(vec3(0.110, 0.055, 0.255), vec3(0.310, 0.165, 0.720), smoothstep(0.0, 0.40, h));
          irisSea = mix(irisSea, vec3(0.545, 0.361, 0.965), smoothstep(0.34, 0.78, h));
          irisSea = mix(irisSea, vec3(0.768, 0.620, 0.992), smoothstep(0.70, 1.00, h));
          return mix(irisSea, crit, u_critical);
        }
        vec3 sea = mix(ION_DEEP, ION_SYS, smoothstep(0.0, 0.38, h));
        sea = mix(sea, ION_CONV, smoothstep(0.30, 0.78, h));
        sea = mix(sea, ION_TOOL, smoothstep(0.68, 1.00, h));
        vec3 darkCamp = mix(CAMP_INDIGO, CAMP_ASTRAL, smoothstep(0.22, 0.96, h));
        return mix(mix(sea, darkCamp, u_camp * 0.22), crit, u_critical);
      }

      vec3 dayCrit = mix(DAY_VIOLET * 0.86, DAY_VIOLET, smoothstep(0.0, 0.34, h));
      dayCrit = mix(dayCrit, DAY_AMBER_RED, smoothstep(0.28, 0.80, h));
      dayCrit = mix(dayCrit, vec3(0.960, 0.560, 0.065), smoothstep(0.76, 1.00, h));
      if (u_accent > 2.5) {
        vec3 dayMono = mix(vec3(0.153, 0.153, 0.165), vec3(0.322, 0.322, 0.357), smoothstep(0.0, 0.50, h));
        return mix(mix(dayMono, vec3(0.455, 0.455, 0.490), smoothstep(0.45, 1.00, h)), dayCrit, u_critical);
      }
      if (u_accent > 1.5) {
        vec3 dayAmb = mix(vec3(0.706, 0.325, 0.035), vec3(0.851, 0.467, 0.024), smoothstep(0.0, 0.50, h));
        return mix(mix(dayAmb, vec3(0.961, 0.620, 0.043), smoothstep(0.45, 1.00, h)), dayCrit, u_critical);
      }
      if (u_accent > 0.5) {
        vec3 dayIris = mix(vec3(0.357, 0.129, 0.714), vec3(0.486, 0.227, 0.929), smoothstep(0.0, 0.50, h));
        return mix(mix(dayIris, vec3(0.659, 0.333, 0.969), smoothstep(0.45, 1.00, h)), dayCrit, u_critical);
      }
      vec3 daySea = mix(DAY_ROYAL, DAY_COBALT, smoothstep(0.0, 0.48, h));
      daySea = mix(daySea, DAY_SKY, smoothstep(0.42, 0.88, h));
      daySea = mix(daySea, DAY_CROWN, smoothstep(0.82, 1.00, h));
      daySea = mix(daySea, mix(DAY_VIOLET, CLD_CONV, 0.32 * h), u_camp * 0.20);
      float warnShift = smoothstep(0.68, 0.85, u_fill);
      daySea = mix(daySea, mix(DAY_ROYAL, DAY_VIOLET, smoothstep(0.10, 0.78, h)), warnShift * 0.68);
      return mix(daySea, dayCrit, u_critical);
    }

    void drawIonDroplet(inout vec3 col, inout float alpha, highp vec2 px, highp vec2 center, float rad, vec3 dropCol, float darkMode) {
      vec2 p = px - center;
      float rLim = rad * 2.2 + 2.0;
      if (dot(p, p) > rLim * rLim) return;
      vec2 q = vec2(p.x * 1.15, (p.y + 0.35 * rad) * 0.68);
      float rn = length(q) / max(0.7, rad);
      float halo = exp(-rn * rn * 2.4);
      float coreDist = length(vec2(p.x * 1.05, p.y * 0.92)) / max(0.6, rad);
      float core = 1.0 - smoothstep(0.35, 0.88, coreDist);
      vec3 bodyTint = darkMode > 0.5 ? mix(dropCol, ION_HAZE, 0.45) : mix(DAY_ROYAL, DAY_SKY, 0.55);
      layerOver(col, alpha, bodyTint, halo * mix(0.68, 0.62, darkMode));
      if (darkMode <= 0.5) {
        float rim = (1.0 - smoothstep(0.62, 1.02, coreDist)) * smoothstep(0.32, 0.68, coreDist);
        layerOver(col, alpha, DAY_MENISCUS, rim * 0.82);
      }
      layerOver(col, alpha, mix(vec3(0.96, 0.99, 1.0), dropCol, 0.28), core * 0.92);
    }

    void main() {
      highp vec2 scaleUv = vec2(v_uv.x, 1.0 - v_uv.y);
      highp vec2 px = vec2(v_uv.x * 96.0, scaleUv.y * 220.0);
      highp float dx = px.x - CX;

      // 1. 一体封闭式修长圆角高硼硅/暗曜石纯透晶舱精确 SDF
      highp float sdfOut = roundedBoxSdf(vec2(dx, px.y - Y_MID_OUT), vec2(R_OUT, H_BOX_OUT), RC_OUT);
      highp float distOut = -sdfOut;
      if (distOut <= -0.8) {
        outColor = texture(u_scaleTex, scaleUv);
        return;
      }

      highp float sdfIn = roundedBoxSdf(vec2(dx, px.y - Y_MID_IN), vec2(R_IN, H_BOX_IN), RC_IN);
      highp float distIn = -sdfIn;
      highp float rOutAtY = capsuleHalfWidth(px.y, TOP_OUT, FLOOR_OUT, R_OUT, RC_OUT);
      highp float rInAtY = capsuleHalfWidth(px.y, TOP_IN, FLOOR_IN, R_IN, RC_IN);
      bool inInnerBore = distIn > -0.6;

      vec3 col = vec3(0.0);
      float alpha = 0.0;

      // 2. 实时 3D 液位与电离激光弯月面坐标
      highp float topChamber = LIP_Y + 8.0;
      highp float botChamber = HEM_Y + 14.0;
      highp float baseSurfY = botChamber - u_fill * (botChamber - topChamber);
      float uIn = (rInAtY > 0.5) ? clamp(dx / rInAtY, -1.0, 1.0) : clamp(dx / R_IN, -1.0, 1.0);
      float au = abs(uIn);
      float slopeTilt = u_tiltTrig.z * dx;
      float waveDisp = sampleWave(uIn);
      float capillary = -1.55 * (au * au * au);

      highp float surfCenterY = baseSurfY + slopeTilt + waveDisp + capillary;
      float perspAmp = (rInAtY > 0.0) ? (0.205 * rInAtY * sqrt(max(0.0, 1.0 - uIn * uIn))) : 0.0;
      highp float surfBackY = surfCenterY - perspAmp;
      highp float surfFrontY = surfCenterY + perspAmp;

      float sumR = max(1e-3, u_ratios.x + u_ratios.y + u_ratios.z);
      float colH = max(12.0, FLOOR_IN - baseSurfY);
      float hFrac = clamp((FLOOR_IN - (px.y - slopeTilt * 0.72 - waveDisp * 0.45)) / colH, 0.0, 1.0);
      vec3 ionBase = evalHorizonSpectrum(hFrac);
      vec3 surfTint = evalHorizonSpectrum(0.96);

      // 3. 玻璃舱空气底衬与白昼高硼硅深蓝折射侧壁
      float bodyAA = smoothstep(-0.55, 0.45, distOut);
      float uOut = clamp(dx / max(1.0, rOutAtY), -1.0, 1.0);
      float auOut = abs(uOut), auOut2 = auOut * auOut, auOutS = sqrt(auOut);
      float lensCurve = auOut2 * auOutS;
      vec3 airBackCol = u_dark > 0.5 ? vec3(0.045, 0.068, 0.125) : DAY_AIR;
      float airBackA = u_dark > 0.5
        ? 0.11 * (0.30 + 0.70 * (auOut2 * auOut * auOutS))
        : mix(0.26, 0.42, lensCurve);
      layerOver(col, alpha, airBackCol, airBackA * bodyAA);

      if (u_dark <= 0.5) {
        float wallBand = smoothstep(3.4, 0.8, distOut) * bodyAA;
        float sideRefract = smoothstep(0.66, 0.98, auOut) * bodyAA;
        float capArc = (smoothstep(TOP_OUT + 6.5, TOP_OUT + 1.2, px.y) + smoothstep(FLOOR_OUT - 7.5, FLOOR_OUT - 1.2, px.y)) * bodyAA;
        float refractMask = clamp(max(wallBand * 0.85, sideRefract * 0.92) + capArc * 0.42, 0.0, 1.0);
        layerOver(col, alpha, DAY_RIM_REF, refractMask * 0.28);
      }

      if (px.y < TOP_OUT + RC_OUT) {
        float dDy = (px.y - (TOP_OUT + 2.8)) / 2.2, dDx = (dx + 5.0) / 10.5;
        float domeGlow = exp(-dDy * dDy - dDx * dDx) * bodyAA;
        vec3 domeCol = u_dark > 0.5 ? mix(ION_HAZE, vec3(1.0), 0.5) : mix(DAY_COBALT, DAY_SKY, 0.45);
        layerOver(col, alpha, domeCol, domeGlow * mix(0.26, 0.32, u_dark));
      }

      // 4. 连续电离能量柱 + 微米星尘缓升
      if (inInnerBore && px.y >= surfBackY - 0.6) {
        float boreMask = smoothstep(-0.45, 0.55, distIn) * smoothstep(-0.5, 0.5, px.y - surfBackY);
        float depthPx = max(0.0, px.y - surfCenterY);
        float nz = sqrt(max(0.0, 1.0 - uIn * uIn));

        highp vec2 flowUv = vec2(dx / 25.0, (px.y + u_time * 10.5) / 38.0);
        float plasma = fbm3(flowUv + vec2(sin(u_time * 0.38) * 0.22, 0.0));
        float field = smoothstep(0.18, 0.84, plasma) * (0.42 + 0.58 * nz);

        vec3 ionBody;
        if (u_dark > 0.5) {
          vec3 darkEdgeTint = mix(ION_DEEP * 0.84, CRIT_DEEP, u_critical);
          vec3 deepBody = mix(darkEdgeTint, ionBase, 0.28 + 0.66 * nz);
          ionBody = deepBody * (0.72 + 0.26 * nz) * (0.88 + 0.18 * field);
          float horizonCrown = exp(-depthPx / 7.5) * (0.35 + 0.65 * nz);
          ionBody += surfTint * horizonCrown * 0.15;
          float subRim = smoothstep(2.4, 0.35, distIn) * smoothstep(-0.2, 0.5, distIn);
          ionBody = mix(ionBody, mix(surfTint, ION_HAZE, 0.30), subRim * 0.38);
          float bx = dx / 11.0, by = (px.y - (FLOOR_IN - 3.0)) / 3.6;
          ionBody += mix(ION_CONV, CRIT_CONV, u_critical) * exp(-bx * bx - by * by) * 0.16;
        } else {
          vec3 lightEdge = mix(DAY_ROYAL * 0.72, DAY_VIOLET * 0.68, u_critical);
          vec3 richBody = mix(lightEdge, ionBase, 0.32 + 0.68 * nz);
          ionBody = richBody * (0.88 + 0.16 * nz) * (0.92 + 0.14 * field);
          float horizonCrown = exp(-depthPx / 8.5) * (0.40 + 0.60 * nz);
          ionBody = mix(ionBody, mix(surfTint, vec3(0.75, 0.92, 1.0), 0.36), horizonCrown * 0.28);
          float subRim = smoothstep(2.6, 0.35, distIn) * smoothstep(-0.2, 0.5, distIn);
          ionBody = mix(ionBody, mix(DAY_RIM_REF, DAY_MENISCUS, 0.45), subRim * 0.42);
          float bx = dx / 11.5, by = (px.y - (FLOOR_IN - 3.2)) / 3.8;
          ionBody += mix(DAY_COBALT, DAY_AMBER_RED, u_critical) * exp(-bx * bx - by * by) * 0.18;
        }

        layerOver(col, alpha, clamp(ionBody, 0.0, 1.0), boreMask * mix(0.93, 0.91, u_dark));

        // 4b. 失重微米星尘半调点阵（fastAsin 替代 asin）
        if (depthPx > 1.8) {
          float arcX = fastAsin(clamp(uIn, -0.96, 0.96)) * R_IN;
          float waveSyncY = slopeTilt * 0.85 + waveDisp * 0.75;
          highp float pTime = px.y - waveSyncY + u_time * 6.2;
          highp vec2 stardustUv = vec2(arcX / 6.0, pTime / 6.0);
          highp vec2 cellId = floor(stardustUv);
          vec2 cellF = fract(stardustUv) - 0.5;
          float rnd = hash12(cellId + vec2(3.7, 9.1));
          vec2 starOff = cellF - vec2((rnd - 0.5) * 0.28, sin(rnd * 6.283 + u_time * 1.2) * 0.12);
          float dotRad = mix(0.09, 0.20, smoothstep(0.18, 0.95, rnd));
          float dotMask = (1.0 - smoothstep(dotRad - 0.07, dotRad + 0.03, length(starOff)));
          float upperBoost = 0.32 + 0.68 * exp(-depthPx / 54.0);
          float twinkle = 0.65 + 0.35 * sin(u_time * 2.1 + rnd * 12.566);
          float stardustVis = dotMask * step(0.36, rnd) * upperBoost * twinkle * nz * smoothstep(0.6, 2.5, distIn) * boreMask;
          vec3 baseStar = u_dark > 0.5 ? mix(ION_TOOL, ION_HAZE, 0.62) : vec3(0.92, 0.98, 1.0);
          vec3 starCol = mix(mix(baseStar, vec3(0.68, 0.75, 1.0), u_camp * 0.42), CRIT_TOOL, u_critical);
          layerOver(col, alpha, min(starCol * 1.22, 1.0), stardustVis * mix(0.62, 0.70, u_dark));
        }

        // 4c. 缓升 3D 星尘微粒与晶莹气泡描边（u_tiltTrig 提至循环外，0 cos/sin）
        if (px.y >= surfCenterY + 1.0) {
          float ca = u_tiltTrig.x, sa = u_tiltTrig.y;
          for (int i = 0; i < 8; i++) {
            vec4 b = u_bubbles[i];
            if (b.w <= 0.0) continue;
            float bRad = b.z, bLim = bRad * 2.2 + 1.4;
            vec2 bp0 = px - vec2(CX + b.x, b.y);
            if (dot(bp0, bp0) > bLim * bLim) continue;
            vec2 bpr = vec2(ca * bp0.x + sa * bp0.y, -sa * bp0.x + ca * bp0.y);
            float asp = max(0.65, u_bubShape[i].x);
            vec2 bp = vec2(bpr.x / asp, bpr.y * asp);
            float bd = length(bp) / max(0.6, bRad);
            float halo = exp(-bd * bd * 1.55) * b.w * boreMask;
            float sparkCore = (1.0 - smoothstep(0.22, 0.76, bd)) * b.w * boreMask;
            layerOver(col, alpha, mix(surfTint, ION_HAZE, 0.45), halo * 0.40);
            if (u_dark <= 0.5) {
              float bubRim = (1.0 - smoothstep(0.72, 1.08, bd)) * smoothstep(0.42, 0.76, bd) * b.w * boreMask;
              layerOver(col, alpha, mix(DAY_MENISCUS, DAY_VIOLET, u_critical), bubRim * 0.85);
            }
            layerOver(col, alpha, vec3(0.95, 0.99, 1.0), sparkCore * 0.88);
          }
        }
      }

      // 5. 3D 折光椭圆液面 + 高对比度弯月面刀锋（复用单次 wL/wR 斜率与曲率差）
      if (inInnerBore) {
        float boreMask = smoothstep(-0.35, 0.55, distIn);
        float dFront = abs(px.y - surfFrontY);
        bool inDisc = px.y >= surfBackY - 0.5 && px.y <= surfFrontY + 0.5;
        bool needSlope = inDisc || (u_dark > 0.5 && dFront < 5.0);
        float wSlopeAbs = 0.0, wCurvAbs = 0.0;
        if (needSlope) {
          float wR = sampleWave(min(1.0, uIn + 0.06));
          float wL = sampleWave(max(-1.0, uIn - 0.06));
          wSlopeAbs = abs(wR - wL);
          wCurvAbs = abs(wL + wR - 2.0 * waveDisp);
        }

        if (inDisc) {
          float discV = clamp((px.y - surfBackY) / max(0.8, surfFrontY - surfBackY), 0.0, 1.0);
          float excite = smoothstep(0.08, 0.40, wSlopeAbs + wCurvAbs * 0.5 + abs(u_tilt) * 0.6);
          vec3 discCol = u_dark > 0.5
            ? mix(surfTint * 0.78, mix(surfTint, ION_HAZE, 0.42), 0.32 + 0.68 * discV)
            : mix(mix(DAY_ROYAL, DAY_SKY, 0.58), mix(DAY_SKY, vec3(0.76, 0.93, 1.0), 0.52), 0.28 + 0.72 * discV);
          discCol = mix(discCol, vec3(0.90, 0.96, 1.0), excite * 0.28);
          float discMask = smoothstep(-0.45, 0.45, px.y - surfBackY) * smoothstep(-0.45, 0.45, surfFrontY - px.y) * boreMask;
          layerOver(col, alpha, discCol, discMask * mix(0.68, 0.54, u_dark));
        }

        float dBack = abs(px.y - surfBackY);
        float backArc = (1.0 - smoothstep(0.18, 0.82, dBack)) * boreMask;
        vec3 backCol = u_dark > 0.5 ? mix(surfTint, ION_HAZE, 0.55) : mix(DAY_MENISCUS, DAY_SKY, 0.45);
        layerOver(col, alpha, backCol, backArc * mix(0.64, 0.50, u_dark));

        float dUnder = abs(px.y - (surfFrontY + 1.2));
        float underShadow = (1.0 - smoothstep(0.2, 0.92, dUnder)) * boreMask * step(px.y, FLOOR_IN - 0.5);
        layerOver(col, alpha, u_dark > 0.5 ? ION_DEEP : DAY_ROYAL * 0.58, underShadow * mix(0.52, 0.46, u_dark));

        float dfS = dFront / 2.1;
        float laserHalo = exp(-dfS * dfS) * boreMask;
        float laserBlade = (1.0 - smoothstep(0.32, 0.95, dFront)) * boreMask;
        if (u_dark > 0.5) {
          float prismShift = smoothstep(0.05, 0.32, wSlopeAbs + abs(u_tilt) * 0.7);
          vec3 baseBladeCol = mix(mix(ION_TOOL, ION_HAZE, 0.68), vec3(0.74, 0.82, 1.0), u_camp * 0.24);
          vec3 prismBladeCol = mix(ION_CONV, mix(CAMP_ASTRAL, ION_TOOL, 0.5 + 0.5 * uIn), clamp((uIn + 1.0) * 0.5, 0.0, 1.0));
          vec3 laserCol = mix(baseBladeCol, prismBladeCol, prismShift * (1.0 - u_critical) * 0.58);
          if (u_critical > 0.5) laserCol = mix(CRIT_TOOL, vec3(1.0, 0.97, 0.86), 0.48);
          layerOver(col, alpha, laserCol, laserHalo * 0.36);
          layerOver(col, alpha, mix(laserCol, vec3(0.97, 0.99, 1.0), 0.44), laserBlade * 0.92);
        } else {
          vec3 dayBlade = u_critical > 0.5 ? mix(vec3(0.76, 0.25, 0.04), DAY_AMBER_RED, 0.5) : DAY_MENISCUS;
          layerOver(col, alpha, dayBlade, laserHalo * 0.38);
          layerOver(col, alpha, dayBlade, laserBlade * 0.95);
          float specLine = (1.0 - smoothstep(0.15, 0.58, abs(px.y - (surfFrontY - 0.55)))) * boreMask * (1.0 - 0.45 * au);
          layerOver(col, alpha, vec3(0.94, 0.99, 1.0), specLine * 0.72);
        }
      }

      // 6. 空气段内壁残留电离润湿细丝 & 显式下落光滴
      if (inInnerBore && px.y < surfCenterY) {
        float wetSpan = 54.0;
        vec3 wetCol = u_dark > 0.5 ? mix(surfTint, ION_HAZE, 0.48) : mix(DAY_COBALT, DAY_SKY, 0.5);
        if (dx < 0.0 && u_wetL > 0.01 && px.y > surfCenterY - u_wetL * wetSpan) {
          float wRatio = 1.0 - clamp((surfCenterY - px.y) / (u_wetL * wetSpan), 0.0, 1.0);
          float wallMask = smoothstep(2.0, 0.3, distIn) * smoothstep(-0.2, 0.3, distIn);
          layerOver(col, alpha, wetCol, wallMask * wRatio * 0.56);
        }
        if (dx > 0.0 && u_wetR > 0.01 && px.y > surfCenterY - u_wetR * wetSpan) {
          float wRatio = 1.0 - clamp((surfCenterY - px.y) / (u_wetR * wetSpan), 0.0, 1.0);
          float wallMask = smoothstep(2.0, 0.3, distIn) * smoothstep(-0.2, 0.3, distIn);
          layerOver(col, alpha, wetCol, wallMask * wRatio * 0.56);
        }
      }

      for (int i = 0; i < 4; i++) {
        vec4 dr = u_drops[i];
        if (dr.w <= 0.0) continue;
        drawIonDroplet(col, alpha, px, vec2(CX + dr.x, dr.y), dr.z, surfTint, u_dark);
      }

      // 7. 垂直玻璃折射丝
      if (px.y > TOP_OUT + 9.0 && px.y < FLOOR_OUT - 9.0) {
        bool submerged = px.y >= surfCenterY;
        float fineAxisX = CX - R_OUT * 0.72 + (submerged ? 1.0 : 0.0);
        float fineThread = (1.0 - smoothstep(0.18, 0.85, abs(px.x - fineAxisX)))
          * smoothstep(TOP_OUT + 9.0, TOP_OUT + 22.0, px.y)
          * (1.0 - smoothstep(FLOOR_OUT - 22.0, FLOOR_OUT - 9.0, px.y))
          * smoothstep(0.8, 1.8, distOut);
        vec3 threadCol = u_dark > 0.5
          ? vec3(0.78, 0.89, 1.0)
          : (submerged ? vec3(0.95, 0.99, 1.0) : mix(DAY_RIM_REF, DAY_COBALT, 0.42));
        layerOver(col, alpha, threadCol, fineThread * (u_dark > 0.5 ? 0.32 : (submerged ? 0.56 : 0.34)));
      }

      if (u_hoverSlice >= -0.5) {
        float midFrac = u_hoverSlice < 0.5
          ? (u_ratios.x * 0.5) / sumR
          : (u_hoverSlice < 1.5 ? (u_ratios.x + u_ratios.y * 0.5) / sumR : (u_ratios.x + u_ratios.y + u_ratios.z * 0.5) / sumR);
        float sliceY = FLOOR_IN - colH * midFrac;
        float sDist = abs(px.y - (sliceY + 0.14 * max(0.0, rOutAtY - abs(dx))));
        float hRing = (1.0 - smoothstep(0.25, 1.15, sDist)) * bodyAA;
        layerOver(col, alpha, u_dark > 0.5 ? ION_HAZE : vec3(1.0), hRing * 0.84);
      }

      float rimMask = smoothstep(1.65, 0.95, distOut) * smoothstep(-0.35, 0.35, distOut);
      float prismGrad = 0.5 + 0.5 * sin(px.y * 0.032 - u_time * 0.40 + dx * 0.04);
      vec3 darkRimLeft = mix(vec3(0.72, 0.85, 0.98), mix(vec3(0.22, 0.48, 0.92), vec3(0.48, 0.56, 0.92), prismGrad), 0.30);
      vec3 lightRim = mix(DAY_RIM_REF, vec3(0.118, 0.161, 0.231), 0.52 + 0.25 * smoothstep(-0.6, 0.7, uOut));
      vec3 rimCol = u_dark > 0.5 ? mix(darkRimLeft, vec3(0.20, 0.30, 0.46), smoothstep(-0.6, 0.7, uOut)) : lightRim;
      layerOver(col, alpha, rimCol, rimMask * mix(0.82, 0.84, u_dark));

      // 8. Mono 钛银单色纯化 + 抖动 + 刻度小纹理 premultiplied alpha 混合叠加
      if (u_accent > 2.5 && u_critical < 0.5) {
        float monoLum = dot(col, vec3(0.299, 0.587, 0.114));
        col = mix(col, vec3(monoLum * 0.99, monoLum, monoLum * 1.01), 0.94);
      } else if (u_accent > 0.5 && u_dark <= 0.5 && u_critical < 0.5) {
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        vec3 toneTint = u_accent > 1.5 ? vec3(lum * 1.24, lum * 0.88, lum * 0.52) : vec3(lum * 0.96, lum * 0.78, lum * 1.28);
        col = mix(col, clamp(toneTint, 0.0, 1.0), 0.24 * (1.0 - step(surfBackY, px.y)));
      }
      float n1 = hash12(gl_FragCoord.xy + fract(u_time * 7.0) * 31.0);
      float n2 = hash12(gl_FragCoord.xy + vec2(17.31, 41.7));
      float dither = (n1 + n2 - 1.0) / 255.0;
      vec3 vCol = clamp(col + vec3(dither), 0.0, 1.0);
      float vA = clamp(alpha + dither * step(0.01, alpha), 0.0, 1.0);
      vec4 sc = texture(u_scaleTex, scaleUv);
      vec3 pmRgb = sc.rgb + vCol * vA * (1.0 - sc.a);
      float pmA = sc.a + vA * (1.0 - sc.a);
      outColor = clamp(vec4(pmRgb, pmA), 0.0, 1.0);
    }
  `;

  function compileProgram(gl, vSrc, fSrc) {
    const compile = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(sh) || 'shader error';
        gl.deleteShader(sh);
        throw new Error(log);
      }
      return sh;
    };
    const vs = compile(gl.VERTEX_SHADER, vSrc);
    const fs = compile(gl.FRAGMENT_SHADER, fSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(prog) || 'link error');
    }
    return prog;
  }

  function traceClosedCapsule(ctx, cx, rSide, topY, botY, rTop, rBot) {
    const rt = Math.max(0, Math.min(rTop, rSide));
    const rb = Math.max(0, Math.min(rBot, rSide));
    const leftX = cx - rSide;
    const rightX = cx + rSide;
    ctx.beginPath();
    ctx.moveTo(leftX + rt, topY);
    ctx.lineTo(rightX - rt, topY);
    ctx.arcTo(rightX, topY, rightX, topY + rt, rt);
    ctx.lineTo(rightX, botY - rb);
    ctx.arcTo(rightX, botY, rightX - rb, botY, rb);
    ctx.lineTo(leftX + rb, botY);
    ctx.arcTo(leftX, botY, leftX, botY - rb, rb);
    ctx.lineTo(leftX, topY + rt);
    ctx.arcTo(leftX, topY, leftX + rt, topY, rt);
    ctx.closePath();
  }

  function traceCapsuleColumn(ctx, cx, rSide, topLeftY, topRightY, floorY, rCorner) {
    const rc = Math.max(0, Math.min(rCorner, rSide));
    const leftX = cx - rSide;
    const rightX = cx + rSide;
    const cornerStartL = Math.max(topLeftY, floorY - rc);
    const cornerStartR = Math.max(topRightY, floorY - rc);
    ctx.beginPath();
    ctx.moveTo(leftX, topLeftY);
    ctx.lineTo(leftX, cornerStartL);
    ctx.arcTo(leftX, floorY, leftX + rc, floorY, rc);
    ctx.lineTo(rightX - rc, floorY);
    ctx.arcTo(rightX, floorY, rightX, cornerStartR, rc);
    ctx.lineTo(rightX, topRightY);
    ctx.closePath();
  }

  function formatTickTokens(v) {
    if (v >= 1e6) {
      const m = v / 1e6;
      return `${Number.isInteger(m) ? m : m.toFixed(1).replace(/\.0$/, '')}M`;
    }
    if (v >= 1e3) {
      const k = Math.round(v / 100) / 10;
      return `${Number.isInteger(k) ? k : k.toFixed(1)}k`;
    }
    return String(Math.round(v));
  }

  /**
   * 挂载 1:1 物理反重力 512K 光学水试管渲染器到指定 <canvas>
   */
  function mountPhysicalWaterVial(canvas, options = {}) {
    const cssW = 96;
    const cssH = 220;
    const reduceMotion = Boolean(options.reduceMotion);
    let ctx2d = null;
    let manualFill = clampFillVal(options.fill ?? 0.46);
    let useManualFill = false;
    let manualDark = options.isDark !== undefined ? Boolean(options.isDark) : true;
    let manualStreaming = options.streaming !== undefined ? Boolean(options.streaming) : false;

    const phys = createWaterVialPhysics({
      fill: manualFill,
      streaming: manualStreaming,
    });

    const userGetState = typeof options.getState === 'function' ? options.getState : null;
    const readExternalState = () =>
      userGetState
        ? userGetState()
        : {
            isDark: manualDark,
            camp: 'gemini',
            critical: manualFill >= 0.85,
            fill: manualFill,
            maxTokens: Number(options.maxTokens) > 0 ? Number(options.maxTokens) : 512000,
            hoveredSlice: -1,
            streaming: manualStreaming,
          };

    let lastExtFill = clampFillVal(readExternalState().fill ?? manualFill);
    const resolveEffectiveState = () => {
      const raw = readExternalState() || {};
      const extFill = clampFillVal(raw.fill ?? manualFill);
      if (Math.abs(extFill - lastExtFill) > 1e-6) {
        lastExtFill = extFill;
        useManualFill = false;
      }
      const effFill = useManualFill ? manualFill : extFill;
      const docEl = typeof document !== 'undefined' ? document.documentElement : null;
      const rawTone = raw.accentTone || docEl?.getAttribute?.('data-ag-cs-accent') || 'follow';
      const rawPal = raw.palette || docEl?.getAttribute?.('data-ag-cs-palette') || 'obsidian';
      const effTone =
        rawTone === 'iris' || rawTone === 'amber' || rawTone === 'mono' || rawTone === 'cobalt'
          ? rawTone
          : rawPal === 'warm'
            ? 'amber'
            : 'cobalt';
      return {
        isDark: raw.isDark !== undefined ? Boolean(raw.isDark) : manualDark,
        lightPreset: raw.lightPreset || 'crystal',
        accentTone: effTone,
        camp: raw.camp === 'claude' ? 'claude' : 'gemini',
        critical: raw.critical !== undefined ? Boolean(raw.critical) : effFill >= 0.85,
        fill: effFill,
        maxTokens: Number(raw.maxTokens) > 0 ? Number(raw.maxTokens) : 512000,
        hoveredSlice: typeof raw.hoveredSlice === 'number' ? raw.hoveredSlice : -1,
        streaming: raw.streaming !== undefined ? Boolean(raw.streaming) : manualStreaming,
        ratios: Array.isArray(raw.ratios) ? raw.ratios : [0.08, 0.27, 0.12],
      };
    };

    let glState = null, glContextLost = false, lastScaleSig = '';
    let scaleCanvas = null, scaleCtx = null;
    const glCanvas = canvas;
    let fbCanvas = null;
    let ptrToggle = null;
    const readVialPerf = () => {
      const rw = typeof globalThis !== 'undefined' && globalThis.__agPrismRippleWorker;
      if (rw && typeof rw.getPerfMode === 'function') return rw.getPerfMode();
      const h = typeof document !== 'undefined' && document.documentElement;
      const raw = (h && ((h.dataset && h.dataset.agCsPerfMode) || (h.getAttribute && h.getAttribute('data-ag-cs-perf-mode')))) || '';
      const v = String(raw).trim().toLowerCase();
      return v === 'performance' || v === 'quality' || v === 'balanced' ? v : 'balanced';
    };
    const glOpts = () => ({ alpha: true, antialias: readVialPerf() === 'quality', premultipliedAlpha: true, preserveDrawingBuffer: false });

    const makeTex = (gl, unit, filter) => {
      if (typeof gl.createTexture !== 'function') return null;
      const tex = gl.createTexture();
      gl.activeTexture?.((gl.TEXTURE0 || 0x84c0) + unit);
      gl.bindTexture?.(gl.TEXTURE_2D || 0x0de1, tex);
      gl.texParameteri?.(gl.TEXTURE_2D || 0x0de1, gl.TEXTURE_MIN_FILTER || 0x2801, filter);
      gl.texParameteri?.(gl.TEXTURE_2D || 0x0de1, gl.TEXTURE_MAG_FILTER || 0x2800, filter);
      gl.texParameteri?.(gl.TEXTURE_2D || 0x0de1, gl.TEXTURE_WRAP_S || 0x2802, gl.CLAMP_TO_EDGE || 0x812f);
      gl.texParameteri?.(gl.TEXTURE_2D || 0x0de1, gl.TEXTURE_WRAP_T || 0x2803, gl.CLAMP_TO_EDGE || 0x812f);
      return tex;
    };

    const buildGlState = (gl) => {
      const prog = compileProgram(gl, VERT_SRC, FRAG_SRC);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const locPos = gl.getAttribLocation(prog, 'a_pos');
      gl.enableVertexAttribArray(locPos);
      gl.vertexAttribPointer(locPos, 2, gl.FLOAT, false, 0, 0);
      gl.useProgram(prog);
      const waveTex = makeTex(gl, 0, gl.NEAREST || 0x2600);
      const scaleTex = makeTex(gl, 1, gl.LINEAR || 0x2601);
      if (waveTex && typeof gl.texImage2D === 'function') {
        gl.activeTexture?.(gl.TEXTURE0 || 0x84c0);
        gl.bindTexture?.(gl.TEXTURE_2D || 0x0de1, waveTex);
        gl.texImage2D(gl.TEXTURE_2D || 0x0de1, 0, gl.RGBA || 0x1908, WAVE_NODES, 1, 0, gl.RGBA || 0x1908, gl.UNSIGNED_BYTE || 0x1401, new Uint8Array(WAVE_NODES * 4));
      }
      if (scaleTex && typeof gl.texImage2D === 'function') {
        gl.activeTexture?.((gl.TEXTURE0 || 0x84c0) + 1);
        gl.bindTexture?.(gl.TEXTURE_2D || 0x0de1, scaleTex);
        gl.texImage2D(gl.TEXTURE_2D || 0x0de1, 0, gl.RGBA || 0x1908, 1, 1, 0, gl.RGBA || 0x1908, gl.UNSIGNED_BYTE || 0x1401, new Uint8Array(4));
      }
      const ul = (n) => gl.getUniformLocation(prog, n);
      const uWaveTex = ul('u_waveTex'), uScaleTex = ul('u_scaleTex');
      if (uWaveTex != null && typeof gl.uniform1i === 'function') gl.uniform1i(uWaveTex, 0);
      if (uScaleTex != null && typeof gl.uniform1i === 'function') gl.uniform1i(uScaleTex, 1);
      return {
        gl, prog, buf, waveTex, scaleTex,
        u: {
          res: ul('u_res'), time: ul('u_time'), dark: ul('u_dark'), fill: ul('u_fill'), tilt: ul('u_tilt'),
          tiltTrig: ul('u_tiltTrig'), tint: ul('u_tint'), camp: ul('u_camp'), accent: ul('u_accent'),
          critical: ul('u_critical'), pendant: ul('u_pendant'), wetL: ul('u_wetL'), wetR: ul('u_wetR'),
          hoverSlice: ul('u_hoverSlice'), drops: ul('u_drops[0]'), bubbles: ul('u_bubbles[0]'),
          bubShape: ul('u_bubShape[0]'), ratios: ul('u_ratios'),
        },
      };
    };

    const swapCanvasFor2D = () => {
      const docRef = canvas?.ownerDocument || (typeof document !== 'undefined' ? document : null), par = canvas?.parentNode;
      if (!docRef?.createElement || !par?.replaceChild) return null;
      try {
        const cv = docRef.createElement('canvas'), c2 = cv?.getContext?.('2d');
        if (!c2) return null;
        cv.width = canvas.width || 0; cv.height = canvas.height || 0;
        if (typeof canvas.className === 'string') cv.className = canvas.className;
        if (canvas.style && cv.style && typeof canvas.style.cssText === 'string') cv.style.cssText = canvas.style.cssText;
        ptrToggle?.(canvas, false); par.replaceChild(cv, canvas);
        fbCanvas = canvas = cv; cachedCanvasRect = null; cachedCanvasRectAt = 0; ptrToggle?.(canvas, true);
        return c2;
      } catch { return null; }
    };
    const restoreGlCanvas = () => {
      if (!fbCanvas || !glCanvas) return;
      try { ptrToggle?.(fbCanvas, false); fbCanvas.parentNode?.replaceChild?.(glCanvas, fbCanvas); fbCanvas.width = fbCanvas.height = 0; } catch {}
      fbCanvas = ctx2d = null; canvas = glCanvas; cachedCanvasRect = null; cachedCanvasRectAt = 0; ptrToggle?.(canvas, true);
    };
    const ensure2dFallback = () => {
      if (!ctx2d && canvas?.getContext) {
        try { ctx2d = canvas.getContext('2d'); } catch { ctx2d = null; }
        if (!ctx2d && glContextLost) ctx2d = swapCanvasFor2D();
      }
      return ctx2d;
    };

    const onGlLost = (ev) => {
      if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
      glContextLost = true; glState = null; dirtyRender = true; lastScaleSig = '';
      ensure2dFallback();
      if (typeof options.onWake === 'function') { try { options.onWake(); } catch {} }
    };

    const onGlRestored = () => {
      if (!glCanvas) return;
      try {
        const gl = glCanvas.getContext('webgl2', glOpts());
        if (gl) {
          restoreGlCanvas();
          glState = buildGlState(gl); glContextLost = false; dirtyRender = true; lastScaleSig = '';
          if (typeof options.onWake === 'function') { try { options.onWake(); } catch {} }
        }
      } catch { glState = null; }
    };

    if (canvas && typeof canvas.getContext === 'function') {
      try {
        const gl = canvas.getContext('webgl2', glOpts());
        if (gl) {
          glState = buildGlState(gl);
          if (typeof canvas.addEventListener === 'function') {
            canvas.addEventListener('webglcontextlost', onGlLost);
            canvas.addEventListener('webglcontextrestored', onGlRestored);
          }
          const docRef = canvas.ownerDocument || (typeof document !== 'undefined' ? document : null);
          if (docRef && typeof docRef.createElement === 'function') {
            scaleCanvas = docRef.createElement('canvas');
            scaleCtx = scaleCanvas && typeof scaleCanvas.getContext === 'function' ? scaleCanvas.getContext('2d') : null;
          }
        }
      } catch (err) {
        if (typeof console !== 'undefined') console.warn('[vial-core] WebGL2 不可用，降级 2D：', err && err.message);
        glState = null;
      }
      if (!glState) ensure2dFallback();
    }

    const getRendererMode = () => (glState && !glContextLost ? 'webgl2' : '2d');
    let lastPointer = null;
    let elapsedTime = 0;
    let settleClock = 0;
    let dirtyRender = false;
    let renderedSig = '';

    const TINT_HORIZON = new Float32Array([0.192, 0.525, 1.0]);
    const TINT_ASTRAL = new Float32Array([0.325, 0.515, 0.98]);
    const TINT_CRITICAL = new Float32Array([0.96, 0.62, 0.07]);
    const dropArr = new Float32Array(16);
    const bubArr = new Float32Array(32);
    const bubShapeArr = new Float32Array(16);
    const waveTexBuf = new Uint8Array(WAVE_NODES * 4);
    const snapBuf = {};

    const buildVisualSig = (st) =>
      `${st.isDark ? 1 : 0}|${st.lightPreset}|${st.camp}|${st.critical ? 1 : 0}|${st.hoveredSlice}|${st.maxTokens}|${st.fill.toFixed(4)}|${st.accentTone}`;

    const notifyWake = () => {
      dirtyRender = true;
      if (typeof options.onWake === 'function') {
        try {
          options.onWake();
        } catch {}
      }
    };

    let cachedCanvasRect = null;
    let cachedCanvasRectAt = 0;
    const readCanvasRect = (force = false) => {
      const now = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
      if (!force && cachedCanvasRect && now - cachedCanvasRectAt < 250) {
        return cachedCanvasRect;
      }
      cachedCanvasRect = canvas.getBoundingClientRect();
      cachedCanvasRectAt = now;
      return cachedCanvasRect;
    };

    const onPointerMove = (evt) => {
      const rect = readCanvasRect(false);
      if (!rect || !rect.width || !rect.height) return;
      const rx = evt.clientX - rect.left;
      const ry = evt.clientY - rect.top;
      if (lastPointer) {
        const vx = Math.max(-24, Math.min(24, evt.clientX - lastPointer.cx));
        const vy = Math.max(-24, Math.min(24, evt.clientY - lastPointer.cy));
        const normX = (rx - TUBE_X) / TUBE_IN_R;
        const normY = (ry - (LIP_Y + 8)) / (HEM_Y - LIP_Y + 6);
        phys.injectFingerPoke(normX, normY, vx, vy);
        notifyWake();
      }
      lastPointer = { x: rx, y: ry, cx: evt.clientX, cy: evt.clientY };
    };
    const onPointerDown = (evt) => {
      const rect = readCanvasRect(true);
      if (!rect || !rect.width || !rect.height) return;
      const rx = evt.clientX - rect.left;
      const ry = evt.clientY - rect.top;
      const normX = (rx - TUBE_X) / TUBE_IN_R;
      const normY = (ry - (LIP_Y + 8)) / (HEM_Y - LIP_Y + 6);
      phys.injectFingerPoke(normX, normY, (Math.random() - 0.5) * 8, -4);
      phys.injectSlosh(normX >= 0 ? 1.25 : -1.25);
      notifyWake();
    };
    const onPointerLeave = () => {
      lastPointer = null;
      cachedCanvasRect = null;
      cachedCanvasRectAt = 0;
    };

    ptrToggle = (el, on) => {
      const m = on ? 'addEventListener' : 'removeEventListener';
      if (!el || typeof el[m] !== 'function') return;
      el[m]('pointermove', onPointerMove);
      el[m]('pointerdown', onPointerDown);
      el[m]('pointerleave', onPointerLeave);
    };
    ptrToggle(canvas, true);

    // 右侧 512K 动态激光微刻标尺（浅色加深为清晰石板蓝灰 rgba(30, 41, 59, 0.62)）
    const drawScaleMarks = (ctx, st, curFill) => {
      const isDark = Boolean(st.isDark);
      const maxTok = Number(st.maxTokens) > 0 ? Number(st.maxTokens) : 512000;
      const tickX = TUBE_X + TUBE_OUT_R + 2.4;
      const topChamber = LIP_Y + 8;
      const botChamber = HEM_Y + 14;
      const hChamber = botChamber - topChamber;

      ctx.save();
      ctx.font = '500 9px "JetBrains Mono", "Google Sans Mono", ui-monospace, SFMono-Regular, monospace';
      ctx.textBaseline = 'middle';

      for (const subFrac of [0.125, 0.375, 0.625, 0.875]) {
        const sy = Math.round(botChamber - subFrac * hChamber);
        ctx.fillStyle = isDark ? 'rgba(168, 190, 224, 0.18)' : 'rgba(30, 41, 59, 0.24)';
        ctx.fillRect(tickX, sy - 0.4, 2.0, 0.85);
      }

      const tone = st.accentTone || 'cobalt';
      const activeCols =
        tone === 'mono'
          ? isDark ? ['#71717A', '#A1A1AA', '#E4E4E7'] : ['#3F3F46', '#52525B', '#71717A']
          : tone === 'amber'
            ? isDark ? ['#B45309', '#D97706', '#FBBF24'] : ['#92400E', '#B45309', '#D97706']
            : tone === 'iris'
              ? isDark ? ['#6D28D9', '#8B5CF6', '#C4B5FD'] : ['#5B21B6', '#7C3AED', '#9333EA']
              : [isDark ? '#2A6EE8' : '#1D4ED8', isDark ? '#3186FF' : '#2563EB', isDark ? '#5CC6FC' : '#0284C7'];
      const majorSpecs = [
        { frac: 0.25, label: formatTickTokens(maxTok * 0.25), activeCol: activeCols[0] },
        { frac: 0.5, label: formatTickTokens(maxTok * 0.5), activeCol: activeCols[1] },
        { frac: 0.75, label: formatTickTokens(maxTok * 0.75), activeCol: activeCols[2] },
      ];
      for (const item of majorSpecs) {
        const ty = Math.round(botChamber - item.frac * hChamber);
        const reached = curFill >= item.frac - 0.012;
        const lineCol = reached
          ? st.critical
            ? isDark ? '#F59E0B' : '#EA580C'
            : item.activeCol
          : isDark
            ? 'rgba(172, 194, 228, 0.28)'
            : 'rgba(30, 41, 59, 0.38)';

        if (reached) {
          ctx.fillStyle = st.critical
            ? 'rgba(234, 88, 12, 0.20)'
            : tone === 'mono'
              ? 'rgba(161, 161, 170, 0.20)'
              : tone === 'amber'
                ? 'rgba(217, 119, 6, 0.18)'
                : tone === 'iris'
                  ? 'rgba(139, 92, 246, 0.18)'
                  : isDark
                    ? 'rgba(92, 198, 252, 0.18)'
                    : 'rgba(37, 99, 235, 0.16)';
          ctx.fillRect(tickX - 0.5, ty - 1.1, 4.5, 2.2);
        }
        ctx.fillStyle = lineCol;
        ctx.fillRect(tickX, ty - 0.5, 3.5, 1.0);

        ctx.fillStyle = reached
          ? isDark
            ? 'rgba(222, 236, 252, 0.88)'
            : 'rgba(15, 23, 42, 0.90)'
          : isDark
            ? 'rgba(140, 154, 178, 0.58)'
            : 'rgba(30, 41, 59, 0.62)';
        ctx.fillText(item.label, tickX + 5.6, ty + 0.3);
      }
      ctx.restore();
    };

    // 2D 降级保底：与 WebGL2 视觉一致的白昼高硼硅折射侧壁 + 皇家钴蓝至晴空蔚蓝液柱
    const gradCache = new Map();
    const getIonCylGrad = (ctx, isDark, tone = 'cobalt') => {
      const key = `${isDark ? 'd' : 'l'}:${tone}`;
      let g = gradCache.get(key);
      if (g) return g;
      g = ctx.createLinearGradient(TUBE_X - TUBE_IN_R, 0, TUBE_X + TUBE_IN_R, 0);
      const edgeL =
        tone === 'mono'
          ? 'rgba(63, 63, 70, 0.30)'
          : tone === 'amber'
            ? 'rgba(146, 64, 14, 0.30)'
            : tone === 'iris'
              ? 'rgba(91, 33, 182, 0.30)'
              : 'rgba(30, 64, 175, 0.32)';
      const edgeD = tone === 'mono' ? 'rgba(24, 24, 27, 0.58)' : 'rgba(15, 23, 58, 0.58)';
      g.addColorStop(0.0, isDark ? edgeD : edgeL);
      g.addColorStop(0.24, 'rgba(255, 255, 255, 0.08)');
      g.addColorStop(0.5, isDark ? (tone === 'mono' ? 'rgba(228, 228, 231, 0.14)' : 'rgba(168, 220, 255, 0.14)') : 'rgba(255, 255, 255, 0.22)');
      g.addColorStop(0.82, isDark ? (tone === 'mono' ? 'rgba(24, 24, 27, 0.38)' : 'rgba(15, 23, 58, 0.38)') : (tone === 'cobalt' ? 'rgba(30, 64, 175, 0.20)' : edgeL));
      g.addColorStop(1.0, isDark ? (tone === 'mono' ? 'rgba(24, 24, 27, 0.64)' : 'rgba(15, 23, 58, 0.64)') : (tone === 'cobalt' ? 'rgba(30, 64, 175, 0.34)' : edgeL));
      gradCache.set(key, g);
      return g;
    };

    const getAirGlassGrad2D = (ctx, tone = 'cobalt') => {
      const key = `airL:${tone}`;
      let g = gradCache.get(key);
      if (g) return g;
      g = ctx.createLinearGradient(TUBE_X - TUBE_OUT_R, 0, TUBE_X + TUBE_OUT_R, 0);
      const rim =
        tone === 'mono'
          ? 'rgba(82, 82, 91, 0.28)'
          : tone === 'amber'
            ? 'rgba(146, 64, 14, 0.26)'
            : tone === 'iris'
              ? 'rgba(91, 33, 182, 0.26)'
              : 'rgba(30, 64, 175, 0.28)';
      const mid = tone === 'mono' ? 'rgba(244, 244, 245, 0.34)' : tone === 'amber' ? 'rgba(254, 243, 199, 0.32)' : 'rgba(224, 235, 250, 0.36)';
      g.addColorStop(0.0, rim);
      g.addColorStop(0.14, mid);
      g.addColorStop(0.5, tone === 'mono' ? 'rgba(244, 244, 245, 0.26)' : 'rgba(224, 235, 250, 0.28)');
      g.addColorStop(0.86, mid);
      g.addColorStop(1.0, rim);
      gradCache.set(key, g);
      return g;
    };

    const drawFallback2D = (ctx, st) => {
      const isDark = Boolean(st.isDark);
      const tone = st.accentTone || 'cobalt';
      const snap = phys.readSnapshotInto(snapBuf);
      const surfY = phys.getSurfacePixelY();
      const tilt = snap.tiltAngle;
      const slope = Math.tan(tilt) * TUBE_IN_R;
      const isClaude = st.camp === 'claude';
      const isCrit = Boolean(st.critical);
      const tCol = (m, a, i, c) => (tone === 'mono' ? m : tone === 'amber' ? a : tone === 'iris' ? i : c);
      const bladeCol = isCrit ? (isDark ? 'rgba(255, 236, 168, 0.94)' : 'rgba(234, 88, 12, 0.96)') : tCol(isDark ? 'rgba(244, 244, 245, 0.94)' : 'rgba(39, 39, 42, 0.96)', isDark ? 'rgba(253, 224, 71, 0.94)' : 'rgba(180, 83, 9, 0.96)', isDark ? 'rgba(221, 214, 254, 0.94)' : 'rgba(109, 40, 217, 0.96)', isDark ? 'rgba(176, 224, 255, 0.94)' : 'rgba(3, 105, 161, 0.96)');

      ctx.save();

      // 1. 高硼硅/暗曜石对称胶囊空气腔背衬与折射侧壁
      traceClosedCapsule(ctx, TUBE_X, TUBE_OUT_R, TOP_OUT, FLOOR_OUT, RC_OUT, RC_OUT);
      ctx.fillStyle = isDark ? (tone === 'mono' ? 'rgba(24, 24, 27, 0.14)' : 'rgba(11, 16, 30, 0.12)') : getAirGlassGrad2D(ctx, tone);
      ctx.fill();

      // 2. 连续电离能量柱
      if (surfY < FLOOR_IN - 0.5) {
        const liqGrad = ctx.createLinearGradient(TUBE_X, FLOOR_IN, TUBE_X, Math.min(FLOOR_IN - 6, surfY));
        const stops = isCrit
          ? (isDark ? [[0, 'rgba(92, 37, 9, 0.92)'], [0.38, 'rgba(189, 84, 19, 0.90)'], [0.75, 'rgba(241, 153, 18, 0.90)'], [1, 'rgba(254, 213, 79, 0.90)']] : [[0, 'rgba(124, 58, 237, 0.94)'], [0.52, 'rgba(234, 88, 12, 0.93)'], [1, 'rgba(245, 158, 11, 0.94)']])
          : tone === 'mono'
            ? (isDark ? [[0, 'rgba(24, 24, 27, 0.92)'], [0.45, 'rgba(82, 82, 91, 0.90)'], [1, 'rgba(212, 212, 216, 0.90)']] : [[0, 'rgba(39, 39, 42, 0.94)'], [0.52, 'rgba(82, 82, 91, 0.93)'], [1, 'rgba(113, 113, 122, 0.94)']])
            : tone === 'amber'
              ? (isDark ? [[0, 'rgba(69, 26, 3, 0.92)'], [0.45, 'rgba(180, 83, 9, 0.90)'], [1, 'rgba(251, 191, 36, 0.90)']] : [[0, 'rgba(146, 64, 14, 0.94)'], [0.52, 'rgba(217, 119, 6, 0.93)'], [1, 'rgba(245, 158, 11, 0.94)']])
              : tone === 'iris'
                ? (isDark ? [[0, 'rgba(46, 16, 101, 0.92)'], [0.45, 'rgba(109, 40, 217, 0.90)'], [1, 'rgba(196, 181, 253, 0.90)']] : [[0, 'rgba(91, 33, 182, 0.94)'], [0.52, 'rgba(124, 58, 237, 0.93)'], [1, 'rgba(168, 85, 247, 0.94)']])
                : isDark
                  ? [[0, 'rgba(15, 23, 58, 0.92)'], [0.36, isClaude ? 'rgba(32, 72, 180, 0.90)' : 'rgba(27, 73, 178, 0.90)'], [0.74, isClaude ? 'rgba(64, 132, 252, 0.90)' : 'rgba(49, 134, 255, 0.90)'], [1, 'rgba(92, 198, 252, 0.90)']]
                  : snap.fill >= 0.72
                    ? [[0, '#1D4ED8'], [0.55, '#4F46E5'], [1, '#7C3AED']]
                    : [[0, 'rgba(29, 78, 216, 0.94)'], [0.52, isClaude ? 'rgba(59, 102, 228, 0.93)' : 'rgba(37, 99, 235, 0.93)'], [1, 'rgba(2, 132, 199, 0.94)']];
        for (const [o, c] of stops) liqGrad.addColorStop(o, c);
        traceCapsuleColumn(ctx, TUBE_X, TUBE_IN_R, surfY - slope, surfY + slope, FLOOR_IN, RC_IN);
        ctx.fillStyle = liqGrad; ctx.fill();
        traceCapsuleColumn(ctx, TUBE_X, TUBE_IN_R, surfY - slope, surfY + slope, FLOOR_IN, RC_IN);
        ctx.fillStyle = getIonCylGrad(ctx, isDark, tone); ctx.fill();
      }

      // 3. 失重微米星尘点阵与晶莹气泡描边
      ctx.fillStyle = isDark
        ? isClaude
          ? 'rgba(182, 198, 255, 0.50)'
          : 'rgba(176, 224, 255, 0.50)'
        : 'rgba(255, 255, 255, 0.68)';
      for (let sy = surfY + 7; sy < FLOOR_IN - 6; sy += 7.5) {
        const half = Math.max(4, Math.min(TUBE_IN_R - 4, TUBE_IN_R - 3));
        for (let sx = -half + 3; sx <= half - 3; sx += 6.2) {
          if (((Math.round(sx + sy) * 37) & 3) === 0) continue;
          ctx.beginPath();
          ctx.ellipse(TUBE_X + sx, sy, 0.7, 0.7, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      for (let i = 0; i < Math.min(8, phys.bubbles.length); i++) {
        const b = phys.bubbles[i];
        if (b.y <= surfY + 2) continue;
        const br = Math.max(0.85, b.r * 0.7);
        ctx.fillStyle = isDark ? 'rgba(220, 242, 255, 0.84)' : 'rgba(240, 249, 255, 0.92)';
        ctx.beginPath();
        ctx.ellipse(TUBE_X + b.x, b.y, br, br, 0, 0, Math.PI * 2);
        ctx.fill();
        if (!isDark) {
          ctx.strokeStyle = isCrit
            ? 'rgba(194, 65, 12, 0.72)'
            : tone === 'mono'
              ? 'rgba(63, 63, 70, 0.68)'
              : tone === 'amber'
                ? 'rgba(180, 83, 9, 0.68)'
                : tone === 'iris'
                  ? 'rgba(109, 40, 217, 0.68)'
                  : 'rgba(29, 78, 216, 0.68)';
          ctx.lineWidth = 0.65;
          ctx.stroke();
        }
      }
      for (let i = 0; i < Math.min(4, phys.fallingDrops.length); i++) {
        const d = phys.fallingDrops[i];
        ctx.fillStyle = bladeCol;
        ctx.beginPath();
        ctx.ellipse(TUBE_X + d.x, d.y, d.r * 0.75, d.r * 1.15, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // 4. 3D 弯月面与色调一致的折射刀锋
      ctx.save();
      ctx.translate(TUBE_X, surfY); ctx.rotate(tilt);
      ctx.fillStyle = isCrit ? 'rgba(234, 88, 12, 0.44)' : tCol(isDark ? 'rgba(212, 212, 216, 0.32)' : 'rgba(82, 82, 91, 0.48)', isDark ? 'rgba(251, 191, 36, 0.36)' : 'rgba(217, 119, 6, 0.50)', isDark ? 'rgba(196, 181, 253, 0.36)' : 'rgba(124, 58, 237, 0.50)', isDark ? 'rgba(92, 198, 252, 0.36)' : 'rgba(2, 132, 199, 0.56)');
      ctx.beginPath(); ctx.ellipse(0, 0, TUBE_IN_R - 0.3, 4.0, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = tCol(isDark ? 'rgba(228, 228, 231, 0.42)' : 'rgba(63, 63, 70, 0.56)', isDark ? 'rgba(253, 224, 71, 0.42)' : 'rgba(180, 83, 9, 0.56)', isDark ? 'rgba(221, 214, 254, 0.44)' : 'rgba(109, 40, 217, 0.56)', isDark ? 'rgba(176, 224, 255, 0.44)' : 'rgba(29, 78, 216, 0.58)');
      ctx.lineWidth = 0.75; ctx.beginPath(); ctx.ellipse(0, 0, TUBE_IN_R - 0.3, 4.0, 0, Math.PI, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = bladeCol; ctx.lineWidth = 1.15;
      ctx.beginPath(); ctx.ellipse(0, 0, TUBE_IN_R - 0.3, 4.0, 0, 0, Math.PI); ctx.stroke();
      ctx.restore();

      // 4b. 悬停切片图例时的 1px 光学聚焦环（2D 保底与 WebGL2 一致）
      if (typeof st.hoveredSlice === 'number' && st.hoveredSlice >= 0 && surfY < FLOOR_IN - 2) {
        const rt = Array.isArray(st.ratios) ? st.ratios : [0.08, 0.27, 0.12];
        const sumR = Math.max(1e-3, (Number(rt[0]) || 0) + (Number(rt[1]) || 0) + (Number(rt[2]) || 0));
        const midFrac =
          st.hoveredSlice < 0.5
            ? ((Number(rt[0]) || 0) * 0.5) / sumR
            : st.hoveredSlice < 1.5
              ? ((Number(rt[0]) || 0) + (Number(rt[1]) || 0) * 0.5) / sumR
              : ((Number(rt[0]) || 0) + (Number(rt[1]) || 0) + (Number(rt[2]) || 0) * 0.5) / sumR;
        const colH = Math.max(12, FLOOR_IN - surfY);
        const sliceY = FLOOR_IN - colH * midFrac;
        ctx.save();
        ctx.strokeStyle = isDark ? 'rgba(176, 224, 255, 0.85)' : 'rgba(255, 255, 255, 0.92)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.ellipse(TUBE_X, sliceY, TUBE_IN_R - 0.8, 2.8, 0, 0, Math.PI);
        ctx.stroke();
        ctx.restore();
      }

      // 5. 垂直折射丝（浅色空气段冷蓝折射丝 + 水柱段晶白高光丝）与外轮廓描边
      const threadX = TUBE_X - TUBE_OUT_R * 0.72;
      const topThreadY = TOP_OUT + 16;
      const botThreadY = FLOOR_OUT - 16;
      if (isDark) {
        ctx.fillStyle = 'rgba(200, 226, 255, 0.32)';
        ctx.fillRect(threadX, topThreadY, 0.8, botThreadY - topThreadY);
      } else {
        const splitY = Math.max(topThreadY, Math.min(botThreadY, surfY));
        if (splitY > topThreadY) {
          ctx.fillStyle =
            tone === 'mono'
              ? 'rgba(82, 82, 91, 0.34)'
              : tone === 'amber'
                ? 'rgba(180, 83, 9, 0.32)'
                : tone === 'iris'
                  ? 'rgba(109, 40, 217, 0.32)'
                  : 'rgba(30, 64, 175, 0.34)';
          ctx.fillRect(threadX, topThreadY, 0.85, splitY - topThreadY);
        }
        if (botThreadY > splitY) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
          ctx.fillRect(threadX + 1.0, splitY, 0.85, botThreadY - splitY);
        }
      }

      traceClosedCapsule(ctx, TUBE_X, TUBE_OUT_R, TOP_OUT, FLOOR_OUT, RC_OUT, RC_OUT);
      ctx.strokeStyle = tCol(isDark ? 'rgba(212, 212, 216, 0.68)' : 'rgba(82, 82, 91, 0.68)', isDark ? 'rgba(251, 191, 36, 0.62)' : 'rgba(146, 64, 14, 0.68)', isDark ? 'rgba(196, 181, 253, 0.64)' : 'rgba(91, 33, 182, 0.68)', isDark ? 'rgba(172, 204, 248, 0.68)' : 'rgba(30, 64, 175, 0.68)');
      ctx.lineWidth = isDark ? 1.0 : 1.15; ctx.stroke(); ctx.restore();
    };

    const stepInternal = (dtSec, isInitBoot) => {
      if (!glState && !ctx2d) return;
      const dt = Math.max(0.001, Math.min(MAX_FRAME_DT, Number(dtSec || 0.016)));
      const st = resolveEffectiveState();
      phys.setStreaming(Boolean(st.streaming));
      if (reduceMotion) {
        phys.snapFillNow(st.fill);
      } else {
        phys.setTargetFill(st.fill);
        if (!isInitBoot) {
          elapsedTime += dt;
          settleClock += dt;
          phys.step(dt);
        }
      }

      const pm = readVialPerf();
      const maxDpr = pm === 'performance' ? 1 : pm === 'quality' ? 2 : 1.5;
      const dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, maxDpr);
      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        lastScaleSig = '';
      }

      const snap = phys.readSnapshotInto(snapBuf);

      const glAlive =
        Boolean(glState && !glContextLost) &&
        (typeof glState.gl.isContextLost !== 'function' || !glState.gl.isContextLost());
      if (glState && !glAlive) {
        glContextLost = true;
        glState = null;
        lastScaleSig = '';
        ensure2dFallback();
      }

      if (glAlive && glState) {
        const { gl, prog, u, waveTex, scaleTex } = glState;
        gl.viewport(0, 0, targetW, targetH);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(prog);

        const tintVec = st.critical ? TINT_CRITICAL : st.camp === 'claude' ? TINT_ASTRAL : TINT_HORIZON;
        dropArr.fill(0);
        for (let i = 0; i < Math.min(4, phys.fallingDrops.length); i++) {
          const d = phys.fallingDrops[i];
          dropArr[i * 4] = d.x; dropArr[i * 4 + 1] = d.y; dropArr[i * 4 + 2] = d.r; dropArr[i * 4 + 3] = 1.0;
        }
        bubArr.fill(0);
        for (let i = 0; i < Math.min(8, phys.bubbles.length); i++) {
          const b = phys.bubbles[i];
          bubArr[i * 4] = b.x; bubArr[i * 4 + 1] = b.y; bubArr[i * 4 + 2] = b.r; bubArr[i * 4 + 3] = b.alpha;
          bubShapeArr[i * 2] = b.aspect || 1.0; bubShapeArr[i * 2 + 1] = 0;
        }
        for (let j = 0; j < WAVE_NODES; j++) {
          const norm = Math.max(0, Math.min(1, (phys.waveH[j] + 16) * (1 / 32)));
          const q = (norm * 65535 + 0.5) | 0;
          const o = j << 2;
          waveTexBuf[o] = (q >> 8) & 255;
          waveTexBuf[o + 1] = q & 255;
          waveTexBuf[o + 2] = 0;
          waveTexBuf[o + 3] = 255;
        }
        if (waveTex) {
          gl.activeTexture?.(gl.TEXTURE0 || 0x84c0);
          gl.bindTexture?.(gl.TEXTURE_2D || 0x0de1, waveTex);
          if (typeof gl.texSubImage2D === 'function') {
            gl.texSubImage2D(gl.TEXTURE_2D || 0x0de1, 0, 0, 0, WAVE_NODES, 1, gl.RGBA || 0x1908, gl.UNSIGNED_BYTE || 0x1401, waveTexBuf);
          } else if (typeof gl.texImage2D === 'function') {
            gl.texImage2D(gl.TEXTURE_2D || 0x0de1, 0, gl.RGBA || 0x1908, WAVE_NODES, 1, 0, gl.RGBA || 0x1908, gl.UNSIGNED_BYTE || 0x1401, waveTexBuf);
          }
        }
        const sSig = `${st.isDark ? 1 : 0}|${st.accentTone}|${st.critical ? 1 : 0}|${st.maxTokens}|${snap.fill >= 0.238 ? 1 : 0}${snap.fill >= 0.488 ? 1 : 0}${snap.fill >= 0.738 ? 1 : 0}|${targetW}x${targetH}`;
        if (sSig !== lastScaleSig && scaleTex && scaleCanvas && scaleCtx) {
          if (scaleCanvas.width !== targetW || scaleCanvas.height !== targetH) {
            scaleCanvas.width = targetW;
            scaleCanvas.height = targetH;
          }
          scaleCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
          scaleCtx.clearRect(0, 0, cssW, cssH);
          drawScaleMarks(scaleCtx, st, snap.fill);
          gl.activeTexture?.((gl.TEXTURE0 || 0x84c0) + 1);
          gl.bindTexture?.(gl.TEXTURE_2D || 0x0de1, scaleTex);
          gl.pixelStorei?.(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL || 0x9241, true);
          gl.texImage2D?.(gl.TEXTURE_2D || 0x0de1, 0, gl.RGBA || 0x1908, gl.RGBA || 0x1908, gl.UNSIGNED_BYTE || 0x1401, scaleCanvas);
          gl.pixelStorei?.(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL || 0x9241, false);
          lastScaleSig = sSig;
        }

        gl.uniform2f(u.res, targetW, targetH);
        gl.uniform1f(u.time, elapsedTime);
        gl.uniform1f(u.dark, st.isDark ? 1.0 : 0.0);
        gl.uniform1f(u.fill, snap.fill);
        gl.uniform1f(u.tilt, snap.tiltAngle);
        if (u.tiltTrig != null) gl.uniform3f(u.tiltTrig, Math.cos(snap.tiltAngle), Math.sin(snap.tiltAngle), Math.tan(snap.tiltAngle));
        gl.uniform3fv(u.tint, tintVec);
        gl.uniform1f(u.camp, st.camp === 'claude' ? 1.0 : 0.0);
        const accentNum = st.accentTone === 'mono' ? 3.0 : st.accentTone === 'amber' ? 2.0 : st.accentTone === 'iris' ? 1.0 : 0.0;
        if (u.accent !== null && u.accent !== undefined) gl.uniform1f(u.accent, accentNum);
        gl.uniform1f(u.critical, st.critical ? 1.0 : 0.0);
        gl.uniform1f(u.pendant, snap.streaming ? snap.pendantSize : 0.0);
        const rt = st.ratios;
        gl.uniform3f(u.ratios, Number(rt[0]) || 0, Number(rt[1]) || 0, Number(rt[2]) || 0);
        gl.uniform1f(u.wetL, snap.wetLeft);
        gl.uniform1f(u.wetR, snap.wetRight);
        gl.uniform1f(u.hoverSlice, st.hoveredSlice);
        gl.uniform4fv(u.drops, dropArr);
        gl.uniform4fv(u.bubbles, bubArr);
        gl.uniform2fv(u.bubShape, bubShapeArr);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      } else if (ctx2d) {
        lastScaleSig = '';
        ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx2d.clearRect(0, 0, cssW, cssH);
        drawFallback2D(ctx2d, st);
        drawScaleMarks(ctx2d, st, snap.fill);
      }

      renderedSig = buildVisualSig(st);
      dirtyRender = false;
    };

    const step = (dtSec) => stepInternal(dtSec, false);

    const isSettled = () => {
      if (dirtyRender) return false;
      const st = resolveEffectiveState();
      if (buildVisualSig(st) !== renderedSig) return false;
      if (reduceMotion) return true;
      if (st.streaming) return false;
      if (settleClock < SETTLE_MIN_AGE_SEC) return false;
      const snap = phys.readSnapshotInto(snapBuf);
      if (Math.abs(st.fill - snap.fill) >= 0.001) return false;
      return phys.isSettled();
    };

    stepInternal(0.016, true);

    return {
      step,
      isSettled,
      setLevel(nextFill) {
        manualFill = clampFillVal(nextFill);
        useManualFill = true;
        phys.setTargetFill(manualFill);
        notifyWake();
      },
      agitate(strength = 1.6) {
        phys.injectSlosh(strength);
        notifyWake();
      },
      impulse(strength = 1.6) {
        phys.injectSlosh(strength);
        notifyWake();
      },
      tilt(angleOrImpulse = 0.18) {
        phys.injectTilt(angleOrImpulse);
        notifyWake();
      },
      setTheme(isDark) {
        manualDark = Boolean(isDark);
        notifyWake();
      },
      wake() {
        notifyWake();
      },
      spawnDroplet() {
        phys.spawnDropletNow();
        notifyWake();
      },
      getDebugState() {
        return {
          rendererMode: getRendererMode(),
          zeroCopy: Boolean(glState && !glContextLost),
          singleCanvas: true,
          settled: isSettled(),
          settleClock: Number(settleClock.toFixed(3)),
          ...phys.getSnapshot(),
        };
      },
      dispose() {
        if (ptrToggle) {
          ptrToggle(canvas, false);
          if (glCanvas && glCanvas !== canvas) ptrToggle(glCanvas, false);
        }
        if (glCanvas && glCanvas.removeEventListener) {
          glCanvas.removeEventListener('webglcontextlost', onGlLost);
          glCanvas.removeEventListener('webglcontextrestored', onGlRestored);
        }
        if (fbCanvas) {
          try { fbCanvas.width = fbCanvas.height = 0; } catch {}
          fbCanvas = null;
        }
        if (glState) {
          const { gl, prog, buf, waveTex, scaleTex } = glState;
          try {
            if (waveTex) gl.deleteTexture?.(waveTex);
            if (scaleTex) gl.deleteTexture?.(scaleTex);
            gl.deleteProgram(prog);
            gl.deleteBuffer(buf);
            const ext = gl.getExtension('WEBGL_lose_context');
            if (ext) ext.loseContext();
          } catch {}
          glState = null;
        }
        if (scaleCanvas) {
          try { scaleCanvas.width = scaleCanvas.height = 0; } catch {}
          scaleCanvas = scaleCtx = null;
        }
        ctx2d = null;
      },
    };
  }

  return {
    WAVE_NODES,
    RC_OUT,
    RC_IN,
    SETTLE_MIN_AGE_SEC,
    createWaterVialPhysics,
    mountPhysicalWaterVial,
  };
});

/**
 * patches/prism-vial/capsule-skin.js - Obsidian Prism capsule skin (vial palettes). Required by pulse-vial-bridge.js (its 2nd UMD argument).
 *
 * VENDORED VERBATIM, UNMODIFIED, from RMvdesi/obsidian-prism
 * vendor/pulse-dashboard/capsule-skin.js @ bf64fdc (v1.0.9-beta.2), GPL-3.0-only.
 * Vendored 2026-12-01 (slice C). Original file header + license intact
 * below; only this fork provenance header was added above the original
 * content. See NOTICE-PRISM.md for attribution and the fork-side
 * adaptations (local-estimate data source, fork adapter gating).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.__agPrismCapsuleSkin = factory();
})(globalThis, function () {
  'use strict';

  const colors = {
    mono: ['475569 94a3b8 cbd5e1', '334155 475569 64748b'],
    iris: ['5b21b6 8b5cf6 c084fc', '5b21b6 7c3aed a855f7'],
    amber: ['92400e f59e0b fcd34d', '92400e d97706 ea580c'],
    cobalt: ['1b49b2 3186ff 5cc6fc', '1d4ed8 2563eb 0284c7'],
    critical: ['c75714 f59e0b ffdb47', '7c3aed ea580c f59e0b'],
  };

  function palette(dark, theme, accent, critical) {
    const tone = critical ? 'critical' : accent === 'follow' ? (theme === 'warm' ? 'amber' : 'cobalt') : accent;
    return (colors[tone] || colors.cobalt)[dark ? 0 : 1].split(' ').map(hex => '#' + hex);
  }

  function isDark(host, doc) {
    const scheme = host?.getAttribute?.('data-pulse-theme') || doc?.documentElement?.getAttribute?.('data-ag-cs-theme') ||
      host?.style?.getPropertyValue?.('--pulse-scheme')?.trim?.();
    if (scheme === 'light' || scheme === 'dark') return scheme === 'dark';
    return !/(?:^|\s)(?:theme-light|light-theme|light)(?:\s|$)/.test([doc?.body, doc?.documentElement].map(el => el?.getAttribute?.('class')).join(' '));
  }

  // Only the inactive chip's original ring is painted. The host owns its metrics and hit target.
  const capsule = '#context-ring{display:inline-block!important;position:relative;width:18px!important;height:5px!important;flex:none;border-radius:999px!important;overflow:hidden;box-shadow:inset 0 1px 1.5px #0006;transform:none!important;transition:none!important;will-change:auto!important;background:var(--pulse-track,#94a3b840)!important}' +
    '#context-ring::after{content:"";position:absolute;inset:0 auto 0 0;height:100%;border-radius:inherit;background:linear-gradient(90deg,var(--capsule-base),var(--capsule-tint))!important;width:var(--capsule-fill)}';

  function createStaticSkins(doc, theme, accent) {
    const skins = new Map();
    function remove(host) {
      const entry = skins.get(host);
      entry?.style?.remove?.();
      skins.delete(host);
      return entry;
    }
    function paint(host, fraction, warn) {
      const root = host?.shadowRoot;
      if (!root) return;
      const pctEl = root.getElementById?.('context-percent') || root.querySelector?.('#context-percent');
      const label = pctEl?.textContent;
      let skin = skins.get(host);
      if (!skin) {
        if (!doc?.createElement) return;
        const style = doc.createElement('style');
        style.setAttribute('data-pv-static', '1');
        root.appendChild(style);
        skin = { style, fraction: 0 };
        skins.set(host, skin);
      }
      if (fraction != null) skin.fraction = fraction;
      else if (label !== skin.label) skin.fraction = (parseFloat(label) || 0) / 100;
      skin.label = label;
      skin.warn = warn ?? (skin.warn ? skin.fraction > .78 : skin.fraction >= .8);
      const [base, tint] = palette(isDark(host, doc), theme(), accent(), skin.warn);
      const pct = Math.max(0, Math.min(100, skin.fraction * 100)).toFixed(1);
      const css = capsule + '#context-ring{--capsule-base:' + base + ';--capsule-tint:' + tint + ';--capsule-fill:' + pct + '%}';
      if (skin.style.textContent !== css) skin.style.textContent = css;
    }
    function reconcile(hosts, selected, previous, visible) {
      const list = Array.isArray(hosts) ? hosts : [];
      for (const host of skins.keys()) {
        if (!list.includes(host) || !visible(host)) remove(host);
      }
      for (const host of list) {
        if (host !== selected && host !== previous && visible(host)) paint(host);
      }
    }
    function refresh() {
      for (const host of skins.keys()) {
        if (host.isConnected === false) remove(host);
        else paint(host);
      }
    }
    function clear() {
      for (const host of skins.keys()) remove(host);
    }
    return { paint, remove, clear, refresh, reconcile };
  }

  return { palette, isDark, createStaticSkins };
});

/**
 * patches/prism-vial/pulse-vial-bridge.js - Obsidian Prism pulse vial bridge (mounts the 96x220 vial canvas beside the composer; data priority agPulseHost.getMetrics -> __agPrismMetricsCall -> DOM scrape).
 *
 * VENDORED VERBATIM, UNMODIFIED, from RMvdesi/obsidian-prism
 * pulse-vial-bridge.js @ bf64fdc (v1.0.9-beta.2), GPL-3.0-only.
 * Vendored 2026-12-01 (slice C). Original file header + license intact
 * below; only this fork provenance header was added above the original
 * content. See NOTICE-PRISM.md for attribution and the fork-side
 * adaptations (local-estimate data source, fork adapter gating).
 */
(function(r,f){typeof exports==='object'?module.exports=f(r,require("./vendor/pulse-dashboard/capsule-skin.js")):r.__agCsPulseVialBridge=f(r,r.__agPrismCapsuleSkin)})(globalThis,function(G,skin){'use strict';let N=null,T1='true',SP='span',DV='div',V0='vial',B0='bar',BK0='blocked',GM='gemini',CL2='claude',EM='—',CL0='class',ST='style',PV0='pv-',Z=s=>s.split('|'),D='data-',DW=D+'warn',DT=D+'dragging',HQ0=D+'has-quota',IC='includeConversations',CN0='conversationId',RM0='remaining',MT0='maxTokens',RI0='resetInMs',GM0='getMetrics',TU='taskUsage',FC='firstChild',CH='childList',AT0='attributes',AF0='attributeFilter',TC='textContent',DS0='getDebugState',K=D+'ag-cs-',CX='context-',QT='quota-',VL=V0+'-',PT='pointer',PM=PT+'move',PD=PT+'down',LY=D+'layout',FS='flex-shrink',HD='hidden',CL='click',PE=PT+'enter',W5='5h',CP='/compact',WW='weekly',TL0=Z('low|tight|ok|idle'),FW=Z('five|week'),SK='agCs.pulseVialMode.v1',BK='__agCsPulseBridgeInst',EB='__agPulseExternalBridge',MK='__agPrismMetrics',HID='ag-pulse-status-bar',P=D+'ag-pulse-',SA=K+'pulse-style',S1=`[${SA}="1"]`,IA=K+'pulse-injected',WB=K+'win-blur',CI=D+'cascade-id',C1=`[${CI}]`,AW=D+'pv-warn',AC=P+'vial-mode',HA=Z('mode|motion|light|preset|crit|pal|accent|corners').map(x=>D+'pv-'+x),[AH,AM,AL,AP,AR,AK,AA,AO]=HA,KS=Z('motion|light-preset|telemetry|palette|accent|corners|code-font|target-fps|lang|ignore-rm').map(x=>K+x),[MO,LP,TL,PL,AT,CN,CF,TF,LG,IR]=KS,A1='aria-',A2=A1+'pressed',TI=t=>`[${D}testid="${t}"]`,G0=/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i,C2=/claude|anthropic/i,C3=/claude|anthropic|sonnet|opus|haiku|gpt|openai/i,IDS=Z(CX+'percent|tps|'+CX+'tokens|'+CX+'model|'+CX+'summary|five-balance|week-balance'),PV='scheme:scm,page:pg,background:bg,card:cd,card-end:ce,foreground:f,chip:ch,muted:mu,subtle:mu,label:lb,hover:hv,hover-text:f,accent:ac,emphasis:em,border:b,separator:d,track:t,control:ct,control-text:ch,menu:mn,selected:sl,ring:ac,ring-track:rt,dot:dt,success:ok,warning:wn,danger:er,shadow:sh,font:ui,font-mono:mo'.replace(/([^,]+):([^,]+),?/g,'--pulse-$1:var(--$2)!;'),K62="#%()*+,-./0123456789:;=>@ABCEFIJMPRSUVX[]abcdefghijklmnopqrstuvwxyz~",D0=Z(";--|px;|px |var(--|\"]|=\"|[data-|card|:is(|px}|bar|ing|2H|width:|.quota-|)D|Dc|5G|.$*|10px|ent|:#f|:#1|font|$0-size:|px!;|ight|ter|seg|px)|6H|border|$8-|tion|gap:|rgba(|$=15,23,42,.|#f59e0b|flex|:not(|pace|100%|grid|pv-|.$I|}$J|,$J|$Mq|:#0|ate|,K|L)|N1L|$=42,32,20,.|$Pq|none|track|#3186ff|trans|cache|top:|0 1|0!;|con|for|2G|H0 |5H| K|{$#|fil$4|;$;|$Mc|$epar$-|%,$t)|margin|#ffffff|pulse-|K$x|0 0 |.chip|.Y $~|blur(|line|.5px|:host|}?*(|color|?,:K|span|auto|wrap|age|ac)|50%|min|?4-$#|De|Dm|Dd|6G|H#000|4H|Kui);|Kb)|}T|siblZ|$(c|c$:|upd$U-|#plugin-?Edialog|:$b|.$c|$v-|?M$g|}?#|?-mu);|us?1|$A?I|trigger|select|#5cc6fc| strong|row|-?b|text-|0deg,|mode|back|{--|mono|px!}|over|:h?k|Dlb:#|10G|Kd)|O$I|?*(?p|$Mbtn|px$R|;$ei$:|.i$js-only)|s$oez)|:$w1|?,-mix(in srgb$V|?x?2 |;?-f)|white-s$C:no?0|?7u:#|?[ed|$R?b|}?ql$3$[|^)) |button| ^+|.style-toggle|hidden|[^.]|.group-|st-child|display|^2:|^3$A|^3in?(-$A|{^3$b|#34d399|opacity|.metric|visib|column|=true]|[aria-|inset|calc(|87171|align| .15s|round|block|left|^J:|radi|$9^Pus:|!;^R|c191|,1.0|255,|)!}.|:fir|head|:#FFFFFFD|Dbg|:1Hsolid |$8^d|G^e|^d?o|^e$y$8)|;^e?>|NtrueL|NYL|14$(|c$-er|$0:500 |G$1$,|$111G|$19$+|e$3:|h^r|$0-w^r600|^s2|let$4-spacZ:|anima$:|posi$::|.Y{$;|$=30,|dl.stats-$F|$Mhd|$6 satur$U(1|$Vem))|$ata|&)b|$jt$-|$m0;$9|?)/1|$9?,:|;&.|;?-lb)|?-wn)|$p?4(3|$q?I|#open-?U|#?U-$-ry|.?E?X|$j?d|#&7|) &8|?gdrop-$q:|$X?h|?kflow:|&=^.|?t:width .2|?+$B?u|)!?z|$B^/)|^8:|&E.|{&E|^>pressed|?gg^F|&M:|{&P|;&P|&PK|&Ut)|OlayoutN^Ied$X|-g^P$-(|?(ar&[|^R999|^R$*|?f^k|?(-^s1|{^xrelative|.&7hero|)!;&:| $Jwell&R|&Uct)|^e?>;&i|&Uhv)|?q&c|bottom|&m:|:cubic-bezier(.22,1|s allow-discrete|#94a3b83|justify-|&r&+:|s ease-| .14&tin,|cursor:|system|shadow|box-&x:|;&y^@ $hH|&z0$osp)|&y$z|&V&z1.5?:|&z0 $w|r:14pxD|Owarn|<*$[|OQN|}.Q::-webkit-scrollY|paddZ|<.:|{</|;</|G</|8<2|!<11|<20 |max-$#|$%details|,.36,1$(|085$(d:|06$(sh:|$.4f7fbD|$.5efe61|Dg0$/|{$0-family:|-9999$2|poin$4|&v<B|s:0 _$7|:$=37,99,235,.|$=68,52,32|$B[style*N|.$C-badge|<M$P$C|T<P)O$CN|{$F-area:1/|}@keyframes $I|hd$Ptl|.r$U-pill|$Itint,$d)|$km:$el$U|::be$ke{|,$yQ))|,.14),$z$hH||:?(ar(0,|langu?1|.<f-|<gop$:s|<h <g^+|07),$h?;3|#quota-?As|.colle?C-notice|$%se?C $%$c|?Eprogress-|,?F .?Eversions>div|$%$c ?J-|T#?U-dashboard,?F)|<q::?gdrop{|?+.nar?b) | ?gwards|?hscm:|?+$B?pl$3$[)|?qcornersNs|?qmo$:N|<xoff$X |?x$xacc$-) |)^)?ppresetNalabas$4$X|?F foo$4^,|^0menu|^:ility:|^4;$A-dire?C:^;|{')$r|;$F-templ$U-^;s:|^@ $z0 .|px,^A100vw - 24$6)|;^C-items:|'.^m;|'/$;|^R^AKcr) - |$=^X^X^X.0|>.^aZ|}&8Q'3&f|$)d^bce$.6f|c$)^bb:|^e$yseparator)!;|;^e?o;|{$1?n$0-w^r500;|^xabsolute;|':^M|:^z41,59,.|^~>div$B.?.?c)|^n10&-.3|&A) ?#&C~$~&C|&C{^w:$I|&F66;$1|}$E&I1|?#T?l,^>expanded^j)&R|0&S0 0;|&S$@1f|&P&]9?eKg0)$V|{'M?2| $Jqs&R&]9?e#d|$):&]16?e#1|}&8Q &f?c &8|&Uc&gKbf)|&ss$C-between| 120m&tout|{&vgrab|-dot{<#7H|<,speedL>|),$~<,|<011H1|{^u0<5|<@$y$0-?i,$y$0)|;<B-ev$-s:|'g$b|<V$Pft|<a&+:\"|'%,<gguide{|,',$n?>|'-<4_13|s{^5'0|'4>&8?fl|nt-variant-numeric:tabular-num|fo'ps|n?dQOag-$xvial-|#co'r?f|'s]|}<xsubtle$X 't|}'t'3^]st-of-type|}.Q,'t|ans<]X(K$Icx,0$6|;tr'x)|'y scale(|&I0'z0.95)"),X=s=>{for(let i=D0.length;i--;)s=s.split(i<13?"DGHKLNOQTWYZ_"[i]:"$?^&<'"[(i-13)/68|0]+K62[(i-13)%68]).join(D0[i]);return s.replace('@PV@',PV).replace(/!/g,'!important')},CSS=X(`?*<udark?6z&o<8ls&o.22<8ui:In$4,&w-ui,-apple-&w,"Segoe UI",sans-serif?7o:Kag-cs-?i-stack,"JetBrains Mono","Cascadia Code",ui-?is$C,SFMono-Regular,?is$C?Br:$,?8<)bf:?%22&%45%$(pg$Sa0c12^c$Se1118$)d$/31722$)e$/71c28'S2151ff5,#0b0d13fa$(b?w4Dsp?waDs:$h8H46?:aDsh$S009Df:#eef1f7Dt?w1?8:'26?Bh:#dae2f0db^#94a0b6b8?mb8c2d4d9Dhv?w2$)t:$w0cDac:$d?6m:?]<>b49b2?8t:#64748bDok:^7Dwn:$@?6r$.^B?7n$Sf121af8Dsl:$d29Drt:&q6;@PV@}@supports(^w-timZ-fun?C<e1)){?*?hls<e.38,.82^V1^V28^V08,1)}^))<ul$3Dbf?IDpg<;bg:$w'59f'6$>135$(sp$.ffD<E$><j?;-$7^z58,138<c$><:$>^lf$Sf172aDt:$><9$>1?Bh$/e293b^#475569?m334155Dhv<F08?Bt<;ac:#2563eb?6m$S284c7<>d4ed8Dok$S59669Dwn:#ea580c?6r:#dc2626?7n^bsl<F12$(rt'=22<~?hpg$.5f2eb^c$.af8f3'53e'6$]^l<E$]<j_-$7<I<c$]<:$]^lf$/^U7Dt:$]<9$]1?Bh:#292524^#57534e?m44403c$)t$.6f4eeDrt:$]22)<v?ppalNwarm&;pg$/10f0d^c$/61412$)d$/^U6$)e:#211d19'S^U6f5,#12100efa$(b<=6?8<=0Df$.2ede4$)h:#e5ddd0db^#a89f91b8?mcbbba8?7n$/71412f8}<wharp&;cr:6px?8r:9W<woft&;c<)dr:18px?+&X{^xfixed!;^M<A$g<A$#$i^s$i?5$i<6$i$v:0!<1$i&>!;'(^.!'h!?+&X>.Y^6!}?*,.Y,.Q$P'i<@?='q}$%?b-top?a,$%?U-val,#$f-c?k?1,#l$Ust-r$U{'q$sb$Pcb>i$Pbtn,?J,?J>i,<h,<i$Ptrk$P$5$Pcmp,<P&*s&*$aY$as&)sk,<X,&4,&6,<m,'#{&apx&A$B&X){$A-shrink:0!}^y2px'/?V?R{?V;?~&S$t!;$8:$i&y$b!;^u4<5$*&b&d?9^p?-ch)$r3$+&=^:le!;'q?t:&M^E,?,^E}'F'25&B^*'F$>05)!?R?a{^t?R .dim{?S'C9?)?R Oi18nN$fL{&F62?R'b?.:la^1{'C$,&A) T$~'bTsvg,.^Fs'c$fL>Tsvg^]^1,.$f-total,.dim'c$jtextL>.&7label),&l&9rZ,'t T&8$c,&8note),<p$kecast,'s^k>$Jrail,T$Jbw$Pcmp$at&)sk)^/^6!'A&e;?M^M6px'A'j·";';-4G$g?3;$e<](-?3,-?3);?S&F32'h<s^y1px<s?#<00 4^o?+?u ^y3px?+?u ?#$p2$l?52$l^u2<20;&s^m;&>!}?q?f]&9rZ&R$jic&[K<[$oused-angle,0deg)$Vrt) 0)$sb^6;$#18G^s$*&>;<%6'h;?V}&l) $Jcb,&l?u $~>$Jcb{^5!$sb>i{^3^I;^s$E;$#K$Ipct,0%);?51$+'M<[)}?qcrit$[&9perc$-$Phd?a<+{&1'w,'k'V^i!&~$Vs&B'w{box-sizZ:$9box^SKcr,$,)!<-$p$*^s5px<--thumb&R&qd;&aW#speed-Q,#$f-Q&228'-<Uin{0%'~'E'z1)}<Usub{0%&I0'E}}'t{$e$km-origin:^A$E - 28$6 0%'y&@?v,<.-^J .2?v,^8&u$e$km&u^2 .14&p}'t'Bin .22s$ols)<t}'t^/'~'u{&3'y?t:^8'[,^2 120m&p'u'Bsub'[<t'u^/&I0'y;&3}<y't,<y$J$5,<y?#{^w?I!?t-dura$::0ms!;&3!}'sNvialL&296'mH1_116$2?4-^u84W's^k&204'mpx!'v'];user-?[?I$r6px'vOdraggZ$[']bZ'4{^3$F!'+?4max(0,1fr) ?/'0$n<3$z8G?M&n7G$9&m^g'4>.hero-label<S1;?50&0;^t'4>$Jacts<S2;&rself:end;$v:0'o{$F-^;:1/-1;$F?c:2;<6$E!;$#fit-&+<1_7G&b&i^i&0;'@5 ?=&>;?d&=ellipsis'o:empty^6$Mact'n4G?M^M?/$smp'e7^f$@6b'J;&1;$0:600 9&- ?=<C$smp?l&R$@38?r'e8$m6$+$;$*&j&~?z;&F9;^n$,/1 ?=^5'/<C;?~?r'j";$#$*^s$*^R?3;&Uem);<#$7?]b8;?V?rO&c<a&U?2;<#$n$d99?r?l$PbtnO&c&I1&/?]52&S$d1f}?J{^s4$+<%5'l}?J>i'P 58%&(!}^0?X,?[{^R?9&j&~<13H7W^0?X?l,?[?l{&.?]47;&k}'k^R8?j'%^,{&b$111W.Q-<f{$9top^g<18$m0;?P$,?@<h,^-&*s)<0$l&V^i}^-{^R7W<i&*<0_7^o?@<i,^--^+&*)&J^j,<i&J^={&Usl)?z&~$Mrail{';7G$g1$l&n1$l$#102<55&,r$3^g;^4'/&s^m$Mwell$p$E<1_'I$8:0;&y$b;')'03px<v&9QOhas-quotaN1L&h$w06'8'12$6<1$72px^))&h#EEF3FA;^e^z64,175,.11);^R<3?;2px&z_$>05<~&h#F2EFE7&/<I,.13)$M'i'9&d.2$M<V$p$E;^4'.base?(;'X&#<00 5px&# ?.{$19G^t;^v.06em;&F52&#?a{^p^t$Mslot$Pcv$p96$2^u20$2?59?9?4-^u20G?V;^3^I$sv{<C$Mft{^q&F64^*T$Jhd ?.$Pft){?,'=62);&E1$Mbw'*$*$v:6$m$,$Mtrk&e;^s6.5<21G^4$r1$+&>;&V&z2?:6'l$Mbw<+ $Jtrk{&y',8$n$@8f$M$5{^s$E&S&]#fff4,$t 78%)$osc,$d)&@2?v,$q^E;<C$M$5?l$P$5Oh?k$[{$q:br$3ness(1.22)$M$5Oactive$[{?52?)$Mth{';85%;$g1G&n1G$#1G&P$@8c'h$Mtl{&F78$r6px^*$Jtl{&F92}&f?c{$v:2$m4px'Usummary{$116$+^t;^v-.02em'Utokens{'@$omo);?-mu)?@$%Y-^a,<k$at){?P<38&,top^g}.spot'aK?2?@<P){&j<11.$n6$+^q^t&0}<RokL{&.^745&S^714;?-ok)}<Rt$3L{&1&/$@57'J}<RlowL,<RexhaustL,<MOcritical^j{?-er)&/#f^B61&S#f^B20}<7{?P7WT<m$aY,.$f-me$4,?F .<n$c){^s?9<%4;&>?@<pactual<Jdanger$X<JwarnZ$X$as)'P 62%&(!}<k{$;5WT$%?A,'>,&5,<l<o){'13$6;&j}$%?A,&5<0$79px&~}$%?A?l{&k&/?y42%,?>)}.?A-Y{^s3$+&V}^~{$;6W'><o<0$78^f?o}^~>.?.?c<05&,$g1Hdashed ?o}#task-subag$-s{?-em);^t}<X<0_7^f?y34$u)}&5{?P$,}&4<0?;9^f?y36%,?>)&S?y13$u?z;^t}&4?l&R?y22$u;$9?-?2}.scope-note{$110$+&F85}<l{?P<37H9W&6<03H8^f$t}&6?l{$9?-b);&k}<q{'(^:le!'g?/^SKdr,14$6!^i!;&Ubg&B!&~,0 28H80?:a,$z$h?:4!}<r&P$=5,8,15,.62&g?%8&%25%)^*<r&P$>3&g?%6$6}<y<r&:$b!}?F{'V}?F #?Ei$j{&j;^R9W?F #<nfill'P&(}'#<0$n13?st'*7^o$Rh{^4'/'X$r?9$A-?0:?0$Rtitle&*'n5?stitle{^t;^p?-f)$Rtab{$8:'I?S^n9&-.2 ?=<C^(s'*6?)^({^3$F'+4_1fr ?/'08?slbl{?S$1?n?~$RY&e$Rs{':^@:0 ?/ 0 0&@4?v^(<+'R97706$Vwn))!^(<*N2L'Rc2626$Ver))!$Rval'9'q;?-ch);?~;?d^C:r$3;?576?stask{^C-self:$A-start;^5'0$*?P1<2_8G&i'8?S^q&d.35;'q}`),UD_CSS=X(`.p?1&R^Pal&[62% 200Hat ?3 0%,<z7$u,$t),$y&M^[p?1-^a&R$t<48H2?;0!}.live'a$ysuccess)}.a?Cs^,,.year-?X{^h^S8?j.tabs^,^>^%^=:af$4{^uG^R$l<#8H<z55$u}.totals{$;$,!;$9&n0<44$m4$2?M&n14?j^9'd4$2^h^S?n&P&]18?e?x$x$keg^F) 3%<b<b<(0d}^9+^9{$9^J^d$y$8^[value'f);$120G^v-.03em}.$5{^h&S$y$c)^S<32?)}.$5^,&J^=&R$y^%)!<(14}.year-menu,.tip{&:?%16&%40%);^h!<(12,$h$740H$y&x^[heat-?0,.chart-?0'd2$2^R?n'7&P?x$xQ) 58$u}.^%{?P4<210H12$2'7^R9W.table td$B^]^1)'f)}#?U-intro-done,.^%^,{&a?j`),L0=Z('实体试管,實體試管,Vial,試験管,시험관,Tubo,Fiole,Gefäß,Tüp|极简长条,極簡長條,Bar,スリムバー,슬림바,Barra,Barre,Leiste,Çubuk|系统与规则,系統與規則,System & Rules,システム規約,시스템·규칙,Sist. y reglas,Syst. & règles,Syst. & Regeln,Sistem ve Kurallar|对话消息,對話訊息,Messages,会話履歴,대화 기록,Mensajes,,Nachrichten,Mesajlar|工具输出,工具輸出,Tool Output,ツール出力,도구 출력,Salida,Outils,Ausgabe,Araç Çıktısı|配额,配額,Quota,枠,할당량,Cuota,Quota,Kontingent,Kota|模型配额,模型配額,Model Quota,モデル枠,모델 할당,Cuota,Quota,Kontingent,Model Kotası|即将刷新,即將刷新,Resetting soon,更新中,곧 갱신,Pronto,Bientôt,Bald,Yakında|已填入,,Inserted,入力済,입력됨,Insertado,Inséré,Eingefügt,Eklendi|已复制,已複製,Copied,コピー済,복사됨,Copiado,Copié,Kopiert,Kopyalandı|填入 ~,,Insert ~,~ を入力,~ 입력,Insertar ~,Insérer ~,~ einfügen,~ ekle|额度偏低,額度偏低,Low Quota,残枠少,할당 부족,Cuota baja,Quota bas,Knapp,Düşük Kota|余量偏紧,餘量偏緊,Running Low,残り少なめ,잔여 적음,Casi agotada,Presque épuisé,Wird knapp,Azalıyor|充裕,,Healthy,余裕あり,여유,Óptima,Optimal,Reichlich,Yeterli|待命,,Idle,待機中,대기 중,Inactivo,Inactif,Bereit,Boşta|周额度,週額度,Weekly,週間枠,주간,Semanal,Hebdo,Woche,Haftalık|5h窗口,5h視窗,5h Win,5h枠,5h 창,5h,,,5s|主会话,主會話,Main,メイン,메인,Principal,,Haupt,Ana|^子代理,,^Sub,^サブ,^서브,^Sub,^Sous,^Sub,^Alt'.replace(/~/g,CP).replace(/\^/g,'Swarm/')).map(r=>{let p='';return r.split(',').map(c=>(p=c||p))}),gL=(r,w)=>((!r||r==='auto')&&(r=(w||G).navigator?.language||''),/^zh[-_](tw|hant|hk|mo)/i.test(r)?1:/^zh|^yue/i.test(r)?0:{ja:3,ko:4,es:5,fr:6,de:7,tr:8}[r.slice(0,2).toLowerCase()]??2),M=Math,x0=M.max,n0=M.min,r0=M.round,a0=M.abs,fn=Number.isFinite,M5=512e3,pF=parseFloat,f0=(n,k=1)=>n.toFixed(k),HV=Z('g0|ac|em|sl|pv-tint|pv-pct').map(x=>'--'+x),F=Date.now,dp=Date.parse,P9=Promise,cp=(v,a,b)=>x0(a,n0(b,v)),S=f=>{try{return f()}catch{}},ok=(n,l=0)=>fn(n)&&n>=l,oN=v=>ok(v)?v:N,f1=x=>f0(x).replace(/\.0$/,''),kS=n=>!ok(n)?EM:n>=1e6?f1(n/1e6)+'M':n>=1e3?f1(n/1e3)+'k':''+r0(n),fS=s=>ok(s)?`${f0(s,s<10?2:1)}s`:EM,fR=r=>ok(r,1e-6)?`${f0(r)} tok/s`:EM,cM=m=>C2.test(m||'')?CL2:GM,cR=(u,x,p)=>{let t=cp(+u||0,0,1),s,r,m,w,l;return t?(s=n0(t*.34,cp(14e3/(x>0?x:M5),.02,.12)),r=x0(0,t-s),m=+p?.modelSeconds||0,w=+p?.toolSeconds||0,l=r*(m+w>.05?cp(w/(m+w),.16,.42):.24),[s,x0(0,r-l),l]):[0,0,0]},A0='Attribute',sa=(e,m)=>{if(e)for(let k in m){let v=''+m[k];ga(e,k)!==v&&e['set'+A0](k,v)}},ra=(e,...k)=>e&&k.map(x=>e['remove'+A0](x)),ga=(e,k)=>e?.['get'+A0]?.(k),P2='Property',PX='--pv-cx',gp=(e,k)=>e?.[ST]?.['get'+P2+'Value']?.(k)||'',sp=(e,k,v)=>e&&gp(e,k)!==v&&e[ST]['set'+P2](k,v),rp=(e,...k)=>e&&k.map(x=>e[ST]['remove'+P2](x)),tx=(e,v)=>v===void 0?e?.[TC]:e&&e[TC]!==v&&(e[TC]=v),QS='querySelector',qs=(e,s)=>e?.[QS]?.(s),qa=(e,s)=>e?.[QS+'All']?.(s)||[],cl=(e,s)=>e?.closest?.(s),gR=e=>e?.getBoundingClientRect?.(),gi=(e,i)=>e?.getElementById?e.getElementById(i):qs(e,'#'+i),ap=(p,c)=>p.appendChild(c),ib=(p,c,r)=>p.insertBefore(c,r),clr=e=>{while(e?.[FC])e[FC].remove()},stp=e=>(e.preventDefault(),e.stopPropagation()),sh=n=>n?.shadowRoot,ic=n=>n?.isConnected!==!1,uS=r=>{let d=gi(r,'usage-dashboard');return sh(d?.firstElementChild||d?.[FC])},rm=l=>l.forEach(e=>e.remove()),C0=r=>r&&(uS(r)&&rm(qa(uS(r),S1)),rm(qa(r,`${S1},[${IA}="1"],.pv-btn,.pv-acts,.pv-cmp,.pv-rail,.pv-bw,.pv-cb,.pv-qt`))),qI=(g,f)=>{let w=g?.windows,n=g?.name||g?.id,s=`${g?.id||''} ${n||''} ${w?.[W5]?.id||''} ${w?.[WW]?.id||''}`;return/argon|wtu/i.test(s)?['argon','Argon','Gemini (Argon)']:C3.test(s)?[CL2,'Claude','Claude / GPT']:/gemini|google/i.test(s)?[GM,'Gemini','Gemini']:['other',(n||f[0]).slice(0,10),n||f[1]]},qRm=b=>{let v=+(b?.[RM0]??b?.[RM0+'Fraction']);return!b||b.available===!1||b.disabled?N:b.expired?1:ok(v)&&v<=1?v:N},qWn=g=>{let w=g?.windows;return[[W5,w?.[W5]||g?.fiveHour],[WW,w?.[WW]||g?.[WW]]].filter(([,b])=>qRm(b)!==N)},qPk=(g,m,s)=>{let k=/argon/i.test(m)?'argon':C3.test(m)?CL2:GM;return G.__agCsUsageCore?.chooseQuotaGroup?.(g,m,s)||g.find(x=>s&&(x.id===s||x.name===s))||g.find(x=>qI(x)[0]===k)||g.find(x=>qI(x)[0]===GM)||g[0]||N},qEt=(m,r)=>{if(!(m>0)||!fn(m))return r;let s=x0(1,r0(m/1e3)),d=s/86400|0,h=(s%86400)/3600|0,n=(s%3600)/60|0;return d?`${d}d${h}h`:h?`${h}h${n}m`:`${x0(1,n)}m`},qFc=b=>{let r=qRm(b);return r===N?N:{[RM0]:r,[RI0]:x0(0,(dp(b?.resetAt)||0)-F())}},QC='quotaContext',RP='renderer-proxy',LE='local-estimate',ML=MK+'Last',CC='connection',TT='transport',i0=N,M1=(o={})=>{let W=o.win||G,aM=o.allowMultiple;if(!aM){if(i0)return i0.sync(),i0;[W,G].map(x=>S(()=>x?.[BK]?.destroy?.()))}let Q=o.doc||W.document,aP=o.autoPoll===!1,cT=clearTimeout,sT=setTimeout,de=()=>Q?.documentElement,ms=x0(250,+o.pollIntervalMs||2e3),iM=x0(ms,3e3),AF='AnimationFrame',rAF=W['request'+AF]?.bind(W),H=(t,a,k)=>{let e=Q.createElement(t),p,v,c;if(a)for(p in a)(v=a[p])!=N&&(p==='_'?e[TC]=''+v:p==='c'?e.className=''+v:p===HD?e[HD]=!!v:e['set'+A0](p,''+v));if(k)for(c of k)c&&ap(e,c);return e},V=(c,k,a)=>H(DV,{c:PV0+c,...a},k),HS=(c,_,k)=>H(SP,{c:PV0+c,_},k),HB=(a,k)=>H('button',{type:'button',...a},k),sG=()=>o.storage||W.localStorage,gD=k=>ga(de(),k),dH=()=>!!(Q?.hidden||wb||gD(WB)==='1'),PI=(c,k,a)=>({c:PV0+c,[P+k]:1,[IA]:1,...a}),HP=(t,k,a)=>H(t,{[P+k]:1,...a}),v0=S(()=>sG()?.getItem(SK)),gE=(k,s,d,v=gD(k))=>Z(s).includes(v)?v:d,T=i=>L0[i][gL(gD(LG),W)],L1=v=>T(v?0:1),gM=()=>S(()=>W.__agPrismReducedMotion?.()??(gD(IR)!=='1'&&W.matchMedia?.('(prefers-reduced-motion:reduce)')?.matches))?'off':gE(MO,'off|subtle|standard','ultra'),g1=()=>gE(PL,'warm','obsidian'),gP=()=>!z.d&&g1()==='warm'?'alabaster':gE(LP,'alabaster','crystal'),g2=()=>gE(AT,'cobalt|iris|amber|mono','follow'),skins=skin?.createStaticSkins?.(Q,g1,g2)||new Proxy({},{get:()=>S}),g4=()=>gE(TF,'60|120|native','180'),tZ=()=>gD(TL)==='off',nz=()=>dd||tZ(),vO=()=>!!U?.isSettled?.(),vS=()=>S(()=>U?.step(.016)),vI=x=>S(()=>U?.impulse(x)),J=/^(bar|vial)$/.test(v0)?v0:o.defaultMode===B0?B0:V0,dd=!1,wb=!1,dg=!1,px=0,pd,rf=0,t0=0,tm=N,cT0=N,cM0=0,aT=0,pT=0,E,pf,R,C,Y,bt,cB,pE,rE,sl,bw,tL,tR,qE,qT,qP,qB,qR,qK,sg=[],ob,tO,o1=[],o2=[],U,sQ='',lP,lS='',qS=0,z={d:!0,p:'crystal',c:GM,cr:!1,sr:!1,f:0,u:N,mx:M5,m:'',t:N,l:N,tf:N,at:N,rt:[0,0,0],hs:-1,gs:[],tu:N,g:''},PR='ag-prism-',PID=PR+'pulse-bar',CV=TI('conversation-view'),BS=`[${D}${PID}],[${D}${PR}fallback="1"]`,EX=`[${P}bar="${T1}"]`,BA=`#${PID},${BS},#${HID},${EX}`,ED=`[${D}lexical-editor="${T1}"],[contenteditable="${T1}"],textarea`,cV=n=>cl(n,TI('side-question-panel')+','+CV+','+C1),bSc=()=>cV(E)||Q,cOp=(h,c)=>!!(c&&!c[HD]&&ga(h,LY)!==BK0&&(ga(c,'popover')==N||S(()=>c.matches?.(':popover-open'))!==!1)),O=()=>cOp(E,C),cN=()=>!nz()&&J===V0&&U&&O()&&!dH(),B=i=>gi(R,i),dS=()=>IDS.map(k=>tx(B(k))||'').join('|'),on=(e,v,f,c,a=o1)=>{let q='EventListener';e?.['add'+q]&&(e['add'+q](v,f,c),a.push(()=>e['remove'+q](v,f,c)))},on2=(e,v,f,c)=>on(e,v,f,c,o2),cln=a=>{while(a.length)S(a.pop())},xR=()=>(rf&&W['cancel'+AF]?.(rf),rf=t0=0),xP=()=>(tm!==N&&(cT(tm),tm=N),cM0=0),xC=()=>cT0!==N&&(cT(cT0),cT0=N),sU=()=>{let u=uS(R);u&&!qs(u,S1)&&ap(u,H(ST,{[SA]:1,_:UD_CSS}))},y0=()=>(E&&(sa(E,{[AH]:J,[AM]:gM(),[AL]:z.d?0:1,[AP]:gP(),[AR]:z.cr?1:0,[AK]:g1(),[AA]:g2(),[AO]:gE(CN,'sharp|soft','balanced')}),z.wn?sa(E,{[AW]:1}):ra(E,AW),ga(E,LY)===BK0||E.classList?.contains?.('icons-only')?rp(E,FS):sp(E,FS,'0')),sU()),k0=n=>{rf=0;if(!cN())return t0=0;let fi=({60:15.2,120:7.5,native:0})[g4()]??4.8,d;z.sr&&!dg&&z.hs<0&&F()-pT>650&&(fn((d=U?.[DS0]?.())?.waveEnergy)?!d.fallingCount&&d.waveEnergy<.35:fi<15&&F()-aT>1500)&&(fi=x0(fi,33));if(t0>0&&fi>0&&n-t0<fi)return rAF&&!vO()?rf=rAF(k0):t0=0;d=t0>0?cp((n-t0)/1e3,.004,.05):.016;t0=n;S(()=>U.step(d));rAF&&!vO()?rf=rAF(k0):t0=0},I=w=>cN()?(w&&U.wake?.(),!rf&&rAF&&(w||!vO())&&(rf=rAF(k0))):xR(),s0=()=>{xP();if(nz()||aP||dH())return;let p=px||W.agPulseHost?.__prismFallback;cM0=O()?(p?x0(ms,2500):ms):p?(z.sr?x0(ms,3e3):6e3):iM;tm=sT(async()=>{tm=N;nz()||dH()||await sy(1);s0()},cM0);tm?.unref?.()},d0=()=>(xR(),U&&(S(()=>U.dispose()),U=N),clr(sl)),VC=D+VL+'canvas',m0=()=>{if(dd||J!==V0||!sl)return d0();if(U&&qs(sl,`canvas[${VC}="${T1}"]`))return I(0);d0();let c=H('canvas',{c:PV0+'cv',[VC]:T1,width:96,height:220}),r=o.vialCore||W.__agVialCore,v=f=>({isDark:z.d,streaming:z.sr,fill:cp(z.f||f,.06,.95)});ap(sl,c);U=r?.mountPhysicalWaterVial?.(c,{...v(.08),reduceMotion:gM()==='off',onWake:()=>I(0),getState:()=>({...v(.06),lightPreset:z.p,accentTone:g2(),palette:g1(),camp:z.c,critical:z.cr,[MT0]:z.mx,hoveredSlice:z.hs,ratios:z.rt})})||N;I(0)},cx0=()=>C&&rp(C,PX),cX=()=>O()?S(()=>{let w=+W.innerWidth;if(w>0){let tw=n0(J===V0?396:304,w-24),s=C[ST],pv=gp(C,PX),cu=pF(pv)||0,cr=gR(cl(E,'.surface-composer-card,'+TI('agent-input-box'))),mR=cr?.right>0?n0(w-12,cr.right):w-12,lx=pF(s.left),rx,rc,dx;fn(lx)||(fn(rx=pF(s.right))?lx=w-rx-tw:(rc=gR(C))?.width>0&&(rc.left||rc.top)&&(tw=rc.width,lx=rc.left-cu));fn(lx)&&(dx=r0(cp(lx,12,x0(12,mR-tw))-lx),dx?a0(dx-cu)>1&&sp(C,PX,dx+'px'):pv&&cx0())}}):cx0(),fC=()=>{let e=qs(bSc(),ED)||qs(Q,ED),k=!1;e&&S(()=>{e.focus?.();/TEXT|INP/.test(e.tagName)?(e.value=CP,e.dispatchEvent?.(new(W.Event||Event)('input',{bubbles:!0})),k=!0):Q.execCommand?.('insertText',!1,CP)?k=!0:(e[TC]=CP,k=!0)});S(()=>W.navigator?.clipboard?.writeText?.(CP));cB&&(xC(),tx(cB,'✓ '+T(k?8:9)),cT0=sT(()=>{cT0=N;cB&&!dd&&tx(cB,CP)},1400),cT0?.unref?.())},rQ=()=>{if(!qE||!R)return;let[a,b]=FW.map(k=>B(k+'-balance')),eD=a&&tx(a)===EM&&(!b||tx(b)===EM),ex=!eD&&(FW.some(k=>B(k+'-'+QT+'section'))||qs(R,`.${QT}details,.${QT}bar-head,[${D}${QT}section="1"]`)||B(QT+'siblings')),gs=z.gs?.length?z.gs.filter(g=>qWn(g).length):[],tu=z.tu,sN=+(tu?.subagents||0),fb=[T(5),T(6)];if(ex||(!gs.length&&sN<=0))return qE[HD]=!0;qE[HD]=!1;let ag=qPk(gs,z.m,sQ);clr(qB);clr(qR);if(ag){qT[HD]=qP[HD]=!1;tx(qT,qI(ag,fb)[2]);let fs=qWn(ag).map(([w,x])=>[w,qFc(x)]).filter(([,f])=>f),m=n0(2,...fs.map(([,f])=>f[RM0])),i=m>1?3:m<=.15?0:m<=.35?1:2;sa(qP,{[D+'pace']:TL0[i]});tx(qP,T(11+i));if(!(qB[HD]=gs.length<=1))for(let g of gs){let d=g.id||g.name||'',u=HB({c:PV0+'qtab',[P+'qgroup']:d,[A2]:g===ag,_:qI(g,fb)[1]});on(u,CL,e=>(stp(e),sQ=d,rQ()));ap(qB,u)}for(let[w,f]of fs){let r=f[RM0],p=cp(r*100,0,100),q=H('i',{c:PV0+'qs',[P+'quota-fill']:w});q[ST].width=`${f0(p)}%`;ap(qR,V('qrow',[HS('qlbl',T(w===WW?15:16)),V('qbar',[q]),HS('qval',`${r0(p)}%${f[RI0]>0?` · ${qEt(f[RI0],T(7))}`:''}`)],{[D+'window']:w,[DW]:r<=.15?2:r<=.35?1:0}))}}else qT[HD]=qP[HD]=qB[HD]=!0;if(!(qK[HD]=sN<=0)){let t=x=>x?.totalTokens??0,o=t(tu?.own),d=tu?.delegated?t(tu.delegated):x0(0,t(tu?.total)-o);tx(qK,o+d>0?`${T(17)} ${kS(o)} · ${T(18)}(${sN}) ${kS(d)}`:`${T(18)} · ${sN}`)}},u0=()=>{let{hs:h,mx:m,l,t,f,rt,u,tf}=z,p=r0(cp(f,0,9.99)*100),r=rt[h]||0;m||=M5;tx(tL,h>=0&&h<=2?`${T(2+h)} · ~${kS(r0(r*m))} (${f0(r*100)}%)`:`TTFT ${fS(tf)} · TPS ${fR(l??t)}`);tx(tR,`${u!==N?kS(u):`${p}%`} / ${kS(m)}`)},pt=()=>{if(dd||!E||!R||!C)return;let d=z.d=skin?.isDark?.(E,Q)??!0;qs(C,'.'+QT+'details')?sa(C,{[HQ0]:1}):ra(C,HQ0);z.p=gP();let p=g1(),a=g2(),{f,cr}=z,pc=r0(cp(f,0,9.99)*100),w=cr?1:0,vb=J===V0;y0();let K1=skin?.palette?.(d,p,a,0)||Z('#1b49b2|#3186ff|#5cc6fc'),cs=cr&&skin?.palette?.(d,p,a,1)||K1;[K1[0],K1[1],K1[2],K1[1]+(d?'29':'1f'),cs[1],`${f0(cp(f*100,0,100))}%`].map((v,i)=>sp(E,HV[i],v));sa(C,{[AC]:J,[P+'card-width']:vb?396:304});if(!O())return xR(),cx0();bt&&(tx(bt,L1(vb)),sa(bt,{[D+'mode']:J,[A2]:vb}));cB&&(cB[HD]=f<.8,sa(cB,{title:T(10)}));tx(pE,`${pc}%`);sa(pE,{[DW]:w});tx(rE,fR(z.l??z.t));bw&&(bw[HD]=!1,sa(bw,{[DW]:w,[D+'camp']:z.c}));sg.map((s,i)=>{let r=z.rt[i]||0;s[ST].width=`${f0(r*100,2)}%`;sp(s,'--sc',cs[i]);sa(s,{[D+'active']:r>.002?1:0,[D+'hover']:z.hs===i?1:0})});u0();rQ();m0();O()&&U&&!rf&&!vO()&&vS();I(0);cX()},ig=pl=>{let wp=px,tr;pl&&(pl[QC]!==lP?.[QC]&&(z.gs=[],z.tu=N,sQ=''),lP=pl,tr=pl[TT]||pl[CC],tr===RP?px=1:tr==='live'&&!pl[TT]&&(px=0));let x=pl||lP,s=x?.speed||N,c=s?.context||N,sc=bSc(),MT=TI('model-selector-trigger'),re=/(\d+(?:\.\d+)?)\s*%/,pm=(tx(B(CX+'percent'))||'').match(re)||(B(CX+'fill')?.[ST]?.width||'').match(re),okS=v=>v&&v!==EM?v:'',mb=qs(sc,MT)||qs(Q,MT),nm=i=>{let m=(tx(B(i))||'').match(/(\d+(?:\.\d+)?)/);return m?+m[1]:N},pk=(a,b)=>pl?(a??b):(b??a),dP=pm?+pm[1]/100:N,e0=oN(c?.usedFraction),uf=pk(e0,dP)??z.f,ml=okS(c?.model)||s?.model||okS(tx(B(CX+'model'))?.trim())||ga(mb,A1+'label')||tx(mb)?.trim()||z.m||'',mx=c?.[MT0]>0?c[MT0]:M5,u0=oN(c?.usedTokens),u=pl&&u0!==N?u0:(pl?e0:dP)!==N?r0(uf*mx):u0,pN=(v,i)=>pk(oN(v),nm(i)),t=pN(s?.tps,'tps'),l=pN(s?.latestTps,'latest-rate')??t,tf=pN(s?.ttftSeconds,'ttft'),gs=x?.groups??z.gs,tu=s?.[TU]||z.tu||N,at=c?.sampledAt||s?.savedAt||N,g0=`${at||''}|${u??''}|${s?.rounds??''}|${f0(uf,4)}|${t??''}`,cg=!!(z.g&&z.g!==g0),wC=z.cr,wS=z.sr;z.g=g0;cg&&(aT=F());let ts=at?+at||dp(at):NaN,rc=fn(ts)&&a0(F()-ts)<=12e3,sp0=Z('stop|cancel|input-cancel').some(k=>qs(sc,TI(k+'-button')));Object.assign(z,{f:uf,u,mx,m:ml,c:cM(ml),cr:uf>=.85,wn:z.wn?uf>.78:uf>=.8,t,l,tf,at,gs,tu,sr:!!((l>0&&(rc||cg))||sp0),rt:cR(uf,mx,s)});pt();(wp!==px||wS!==z.sr)&&tm!==N&&s0();U&&(z.sr&&cg?(vI(.22),I(0)):!wC&&z.cr?(vI(.85),I(0)):cg&&I(1))},oH=n=>sh(n)&&ic(n)&&ga(n,D+PR+HD)!=='1'&&ga(n,LY)!==BK0&&n[ST]?.display!=='none',aB=(i,s)=>{let a=[...qa(Q,`#${i},${s}`)],g=gi(Q,i);return g&&!a.includes(g)?[g,...a]:a},rB=t=>{let h=t&&(t.matches?.(BA)?t:cl(t,BA)),v;return oH(h)?h:(v=cV(t))?[...aB(PID,BS),...aB(HID,EX)].find(n=>oH(n)&&cV(n)===v)||N:N},fH=()=>{let p=W.location?.pathname;if(qs(Q,'.agy-home,'+TI('home-greeting'))||(p&&!/\/c\/[\da-f-]{8,}/i.test(p)&&!qs(Q,CV+','+C1)))return N;let b=aB(PID,BS),e=aB(HID,EX),a=[...b,...e],k=n=>oH(n)&&a.includes(n);let pick=(k(pf)?pf:0)||rB(Q.activeElement)||a.find(n=>oH(n)&&cOp(n,gi(sh(n),CX+'card')))||(k(E)?E:0)||b.find(oH)||e.find(n=>oH(n)&&ga(n,D+'scope')==='main')||e.find(oH)||e.find(sh)||N;skins.reconcile(a,pick,E,oH);return pick},dt=()=>(d0(),!nz()&&oH(E)&&skins.paint(E,z.f,z.wn),xC(),ob?.disconnect(),tO?.disconnect(),ob=tO=N,cln(o1),C0(R),ra(Y,DT),ra(C,AC,P+'card-width',HQ0),cx0(),ra(E,...HA,AW),rp(E,...HV,FS),E=R=C=Y=bt=cB=pE=rE=sl=bw=tL=tR=qE=qT=qP=qB=qR=qK=N,dg=!1,sg=[],z.hs=-1,lP=N,z.f=0,z.wn=!1,z.g=''),at=tg=>{if(nz()||!Q)return!1;let f=oH(tg)?tg:fH(),r=sh(f);if(!r)return E&&dt(),!1;if(f===E&&R===r&&ic(C))return sU(),!0;dt();let c=gi(r,CX+'card'),AH1={[A1+HD]:T1},ins=(n,x,a)=>x?.parentNode===c?ib(c,n,a?x.nextSibling:x):ap(c,n);if(!c)return!1;let prior=skins.remove(f);z.f=prior?.fraction??((pF(tx(gi(r,CX+'percent')))||0)/100);z.wn=prior?.warn??z.f>=.8;z.cr=z.f>=.85;C0(r);E=f;R=r;C=c;Y=qs(c,'.heading');ap(r,H(ST,{[SA]:1,_:CSS}));sU();on(c,PE,()=>(pT=F(),U&&O()&&(vI(.08),I(1))));on(c,PM,()=>pT=F());on(c,'toggle',()=>(O()?(pt(),aT=F(),I(1),sy()):(y0(),xR(),cx0()),s0()));let cp0=qs(r,`[${D}card="context"]`);cp0&&(ib(cp0,H(SP,PI('cb','chip-minibar',AH1),[H('i')]),B(CX+'ring')?.nextSibling||cp0[FC]),[PE,CL].map(k=>on(cp0,k,()=>(aT=F(),sy()))));if(Y){cB=HB(PI('cmp','compact',{[HD]:!0,title:T(10),_:CP}));on(cB,CL,e=>(stp(e),fC()));bt=HB(PI('btn',VL+'toggle',{[D+'mode']:J,[A2]:J===V0,_:L1(J===V0)}));on(bt,CL,e=>(stp(e),sV(J!==V0)));ap(Y,H(SP,{c:PV0+'acts',[IA]:1},[cB,bt]));let lx=0;on(Y,PD,e=>(pT=F(),J===V0&&!cl(e.target,'button,a,select,input')&&(dg=!0,lx=+e.clientX||0,sa(Y,{[DT]:1}),I(1))));on(W,PM,e=>{if(!dg)return;let x=+e.clientX||0,d=x-lx;lx=x;a0(d)>=1&&U&&(vI(cp(d*.16,-3.2,3.2)),!rf&&vS(),I(0))},!0);Z('up|cancel').map(k=>on(W,PT+k,()=>dg&&(dg=!1,ra(Y,DT)),!0))}pE=HP('strong',VL+'pct');sl=V('slot');rE=HP(DV,VL+'rate',{c:PV0+'ft'});ib(c,H('aside',PI('rail',VL+'rail'),[V('well',[V('hd',[H(SP,{_:'CTX'}),pE]),sl,rE])]),c[FC]);let hS=v=>z.hs!==v&&(z.hs=v,sg.map((x,k)=>sa(x,{[D+'hover']:k===v?1:0})),u0(),U&&O()&&(vS(),I(0)));sg=[0,1,2].map(i=>{let s=H(SP,{c:PV0+'seg',[D+'layer-slice']:i});on(s,PE,()=>hS(i));on(s,PT+'leave',()=>z.hs===i&&hS(-1));return s});tL=HP(SP,'telemetry');tR=HP(SP,'capacity');bw=H(DV,PI('bw','minibar'),[V('trk',[...sg,H('i',{c:PV0+'th',[P+'threshold']:85,...AH1})]),V('tl',[tL,tR])]);ins(bw,B(CX+'track'),1);let HQ=(k,h)=>HP(DV,k,{c:PV0+k,[HD]:h});qT=HP(SP,QT+'title');qP=HP(SP,'pace',{c:PV0+'pace'});qB=HQ('qtabs',1);qR=HQ('qrows');qK=HQ('qtask',1);qE=H('section',PI('qt','quotas',{[HD]:!0}),[V('qh',[HS('qtitle',N,[qT,qP]),qB]),qR,qK]);ins(qE,qs(c,'.card-language')||B(CX+'note'));let M0=W.MutationObserver;if(M0){let ws=O(),wO=tZ(),lk=0,cb0=()=>lk||(lk=1,S(()=>{sU();gD(WB)!=='1'&&(wb=!1);tZ()?(skins.clear(),d0()):skins.refresh();if(tZ()||dH())return xR(),xP(),wO=!0;pt();let n=O();(n&&!ws)||wO?(aT=F(),I(1),sy()):I(0);ws=n;wO=!1;s0()}),lk=0);ob=new M0(cb0);let oA=(t,u,h)=>t&&S(()=>ob.observe(t,u?{[AT0]:!0,[AF0]:u,[CH]:!!h}:{[CH]:!0})),kT=[...KS,WB,K+'theme'],db=W.__agDomBus;oA(c,[HD],1);oA(f,[D+'pulse-theme',LY,D+'collection',CL0]);oA(r);db?.subscribe?o1.push(db.subscribe('pv-attr',cb0,{doc:Q,win:W,observeOptions:{[CH]:!1,subtree:!1,[AT0]:!0,[AF0]:kT}})):oA(de(),[...kT,CL0]);lS=dS();tO=new M0(()=>{if(nz()||!E)return;let n=dS();n!==lS&&(lS=n,ig(N))});for(let i of IDS){let n=B(i);n&&S(()=>tO.observe(n,{[CH]:!0,characterData:!0,subtree:!0}))}}pt();lS=dS();return!0},L=(c,s,i)=>{if(s&&s[CC]!==LE){let m=W[ML]||=new Map(),k=c||'';s[QC]&&s[QC]!==m[QC]&&(m.clear(),m[QC]=s[QC]);m.delete(k);m.set(k,{at:F(),snap:s,inc:!!i,sig:s.sig||''});m.size>16&&m.delete(m.keys().next().value)}},rT=(p,t=2e3)=>new P9(r=>{let k=sT(r,t,0),d=v=>(cT(k),r(v||0));P9.resolve(p).then(d,()=>d(0))}),input=(c,q)=>({[CN0]:c,force:!1,[IC]:q}),fM=(c,q)=>{let m=W[MK+'Bridge'],c0=c||'',l=W[ML]?.get(c0),i=input(c,q),f=W[MK+'Call'],rk=MK+'Resolve',s,k,h,p,u,n=0;if(l?.sig&&(!q||l.inc)){i.lastSig=l.sig;i[QC]=l.snap[QC]}return m?.[GM0]?rT(S(()=>m[GM0](i))):f?.call?(s=W[MK+'Inflight']||=new Map(),k=c0+':'+ +q,(h=s.get(c0+':1')||(!q&&s.get(k)))?rT(h):(p=rT(new P9(r=>{let d=9e8+(++qS),o=W[rk],b=(x,v)=>x===d?(n=1,u(),v?.unchanged?(l=W[ML]?.get(c0),r(l&&v.sig===l.sig&&v[QC]===l.snap[QC]?(l.at=F(),l.snap):0)):r(v)):o?.(x,v);u=()=>W[rk]===b&&(W[rk]=o);W[rk]=b;try{f(JSON.stringify({id:d,input:i}))}catch{n=1,u(),r(0)}})).finally(()=>(u?.(),s.get(k)===p&&s.delete(k))),n||s.set(k,p),p)):0},sy=async bg=>{if(nz())return skins.clear(),d0(),xP(),dG();if(!at())return dG();if(pd)return pd;let host=E,a=W.agPulseHost,c=S(()=>{let d=ga(cl(E,C1),CI)||ga(qs(cl(E,CV),C1),CI);return d&&G0.test(d)?d:W.location?.pathname?.match(/\/c\/([\da-f-]{36})/i)?.[1]||N})||N,q=O(),h=bg===1&&W[ML]?.get(c||'');if(h?.snap&&(!q||h.inc)&&F()-h.at<(q||z.sr?2500:4800))return h.snap!==lP&&ig(h.snap),dG();return(pd=(async()=>{let r,e;if(a?.[GM0]){r=await rT((async()=>a[GM0](input(c,q)))().catch(()=>(e=1,0)),1800);!r&&e&&(r=await rT(S(()=>a[GM0]()),600))}if(!r?.[QC]&&!a?.__prismFallback){let b=await fM(c,q);if(b){let y=r?.speed,w=b.speed;r=y&&r[QC]===b[QC]?{...b,speed:{...w,...y,[TU]:y?.[TU]||w?.[TU]}}:b}}L(c,r,q);pd=N;if(!nz()&&E){if(E!==host)return sy();ig(r||N)}return dG()})())},sV=v=>dd||(J=v?V0:B0,S(()=>sG()?.setItem(SK,J)),at(),pt(),v&&I(1),o.onModeChange?.(J)),sA=t=>{let h=!nz()&&rB(t);return h?(pf=h,h!==E&&(at(h),sy()),E):E||N},dG=()=>({attached:!!(E&&R&&ic(E)),mode:J,motionTier:gM(),targetFps:g4(),lightPreset:gP(),vialMounted:!!U,vialSettled:vO(),rafActive:!!rf,pollSuspended:!!(dH()||tZ()||aP),pollIntervalMs:cM0,cardOpen:O(),camp:z.c,critical:z.cr,streaming:z.sr,usedFraction:z.f,usedTokens:z.u,[MT0]:z.mx,model:z.m,tps:z.t,latestTps:z.l,ttftSeconds:z.tf,hoveredSlice:z.hs,ratios:z.rt.slice(),quotaGroups:z.gs.length,vialDebug:U?.[DS0]?.()||N}),oV=()=>dd||(dH()?(xR(),xP()):tZ()||(aT=F(),O()&&I(1),sy(),s0())),oI=e=>{let t=e?.target,h=!nz()&&rB(t);h&&h!==E&&(pf=h,at(h),sy())};on2(Q,'visibilitychange',oV);[PD,'focusin'].map(e=>on2(Q,e,oI,!0));[1,0].map(b=>on2(W,b?'blur':'focus',()=>(wb=!!b,oV())));on2(Q,'keydown',()=>(wb=!1,aT=F()),!0);let pH=W[EB],xH=e=>{S(()=>pH?.(e));if(nz()||!e)return;let h=oH(e.host)?e.host:N,d=h&&h!==E,v=e.event;if(d&&/mount|render/.test(v))skins.paint(h,e.data?.speed?.context?.usedFraction);if(v==='dispose')return d?(skins.remove(h),pf===h&&(pf=N),0):(dt(),fH()&&at());if(v==='focus')return h&&(pf=h,d&&(at(h),ig(e.data||N)));if(v==='card')return h&&(pf=h,d&&at(h)),O()?pt():(y0(),xR(),cx0()),I(O()?1:0),s0();/mount|render/.test(v)&&(!h||!E||!d||!ic(E))&&(aT=F(),at(),ig(e.data||N))};S(()=>{W[EB]=xH});let ds=()=>{if(dd)return;dd=!0;xP();cln(o2);S(()=>{W[EB]===xH&&(pH?W[EB]=pH:delete W[EB]);[W,G].map(x=>x?.[BK]===A&&delete x[BK])});dt();skins.clear();pf=N;px=0;i0===A&&(i0=N)},A={sync:sy,setVialEnabled:sV,setActiveHost:sA,getActiveHost:()=>E||N,[DS0]:dG,destroy:ds};aM||(i0=A,S(()=>{W[BK]=G[BK]=A}));tZ()||sy();s0();return A};return{STORAGE_KEY:SK,HOST_ID:HID,computeLayerRatios:cR,detectCamp:cM,mountPulseVialBridge:M1}});
/**
 * patches/prism-vial/inline-fallback.js - Obsidian Prism telemetry fallback (exports __agPrismTelemetry; mounts the shadow-DOM status bar; installs the __prismFallback agPulseHost bridge backed by local-estimate).
 *
 * VENDORED VERBATIM, UNMODIFIED, from RMvdesi/obsidian-prism
 * vendor/pulse-dashboard/inline-fallback.js @ bf64fdc (v1.0.9-beta.2), GPL-3.0-only.
 * Vendored 2026-12-01 (slice C). Original file header + license intact
 * below; only this fork provenance header was added above the original
 * content. See NOTICE-PRISM.md for attribution and the fork-side
 * adaptations (local-estimate data source, fork adapter gating).
 */
(function(root,factory){
if(typeof module==='object'&&module.exports){module.exports=factory(root);}else{
try{root.__agPrismTelemetry?.destroy?.();}catch{}
if(typeof window!=='undefined'&&window!==root)try{window.__agPrismTelemetry?.destroy?.();}catch{}
const api=factory(root);root.__agPrismTelemetry=api;if(typeof window!=='undefined')window.__agPrismTelemetry=api;
}
})(typeof globalThis!=='undefined'?globalThis:typeof window!=='undefined'?window:this,function(globalRoot){
'use strict';
const isFn=v=>typeof v==='function',isStr=v=>typeof v==='string',isFin=v=>typeof v==='number'&&Number.isFinite(v);
const gA=(e,k)=>e?.getAttribute?.(k),sA=(e,k,v)=>e?.setAttribute?.(k,v),rA=(e,k)=>e?.removeAttribute?.(k);
const qS=(e,s)=>e?.querySelector?.(s),qA=(e,s)=>e?.querySelectorAll?.(s);
const emitB=(w,p)=>{try{w?.__agPulseExternalBridge?.(p);}catch{}};
const TI=s=>`[data-testid="${s}"]`,TIs=s=>s.split('|').map(TI).join(','),cT=t=>(t!==null&&clearTimeout(t),null),stTm=(fn,ms)=>{const t=setTimeout(fn,ms);t?.unref?.();return t;},on=(e,t,f,c)=>(e?.addEventListener?.(t,f,c),()=>e?.removeEventListener?.(t,f,c)),setIf=(e,k,v)=>{if(gA(e,k)!==v)sA(e,k,v);},qAll=(d,s)=>{let r=isFn(d?.querySelectorAll)?Array.from(d.querySelectorAll(s)):[];if(!r.length&&isFn(d?.querySelector)){const o=d.querySelector(s);if(o)r=[o];}return r;},mkTier=(anc,host)=>({anc,host,ro:null,raf:0,curFtTier:0,curBarTier:0,pendW:0,hasPendW:false,lastW:0,lastFtTv:'',lastBarTv:'',lastWide:false});

const BI='ag-pulse-status-bar',PI='ag-prism-pulse-bar',PA='data-ag-prism-pulse-bar',FA='data-ag-prism-fallback',HA='data-ag-prism-hidden',MB='__agPrismMetricsCall';
const WM=1500,GM=3500,SWM=30,HOM=180,HCM=220,LMX=32,GRE=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,URE=/\/c\/([0-9a-f-]{36})/i;
const TA='data-t',TSA='data-pt',TVS=['0','1','1 2','1 2 3','1 2 3 4','1 2 3 4 5'],FVS=['0','1','1 2'],N0=Date.now,mx=Math.max,mn=Math.min,rd=Math.round;
const CID_A='data-cascade-id',CID_S='['+CID_A+']',CV_S=TI('conversation-view'),AE_A='aria-expanded',IB_S=TI('agent-input-box'),MS_S=TI('model-selector-trigger');
const LE='local-estimate',RP='renderer-proxy',AG='data-ag-cs-',PV='data-pv-',DW='data-warn',CK='conversationId',IK='includeConversations';
const expCss=s=>{
const k='pqrstuvwxyz0123456789abcdefghijklmno',t=[':host([data-no-q="1"][data-t~="','.bar>$2context"]','color:var(--','::before','transparent)',':is(.bar,.bar *)','font-variant-numeric:tabular-nums','position:relative','flex:none','justify-content:','align-items:center','var(--e)',':host([data-t~="','[data-card="','color-mix(in srgb,var(--pt-c) ','overflow:hidden;white-space:nowrap;','transform:scale(.9) translateX(4px);pointer-events:none!important','border-radius:','background:','rgba(148,163,184,.',':host([data-pv-resizing="1"])',':host([data-pv-light="1"])',':is(:hover,[aria-expanded="true"])','transition:','font-size:','opacity:','position:absolute;','flex-shrink:','max-width:','margin:','padding:','.bar .chip',':host(:not(.icons-only))','font-weight:','display:none!','pointer-events:none'];
for(let i=0;i<t.length;i++)s=s.split('$'+k[i]).join(t[i]);
return s.replace(/!(?!important)/g,'!important');
};
const TIER_CSS=expCss('[hidden]{$n}:host{--e:cubic-bezier(.22,1,.36,1);--pt-c:var(--pv-tint,var(--pulse-ring,#3186ff))}.bar{$cgap .28s $0}.bar>:is(.chip,.dot){$4max-width:132px;$e1;transform-origin:right;$cmax-width .28s $0,opacity .17s ease-out,padding .28s $0,margin .28s $0,gap .28s $0,transform .28s $0,background .16s,border-color .22s,box-shadow .22s}.bar>[data-card="cache"]{max-width:240px}$q{$h136px}.bar>.dot{$h16px}:where(.bar>.chip>*:not(.context-ring):not(svg)){$4max-width:108px;flex-shrink:0;$e1;transform-origin:right;$cmax-width .28s $0,opacity .17s ease-out,margin .28s $0,padding .28s $0,transform .28s $0}.context-ring{$ctransform .28s $0}.context-ring[data-anim="1"]{will-change:transform}$11"]) :is(.cache-total,.sub-badge,$2cache"] .dim,.countdown),$14"]) $2context"] .context-label,$15"]) $2context"]>:not(.context-ring){max-width:0!important;flex-shrink:1!important;$e0!;$i0!;$j0!;$5}$11"]) .bar>:is($2speed"],.dot),$12"]) .bar>$2cache"],$13"]) .bar>:is($2week"],$2five"]){$h0!;min-width:0!;$g1!;$e0!;$j0!;$i0!;gap:0!;border:0!;$5}$11"]) .bar>$2speed"]$s,$12"]) .bar>$2cache"]$s,$13"]) .bar>$2week"]$s,$13"]) .bar>$2five"]$s,$13"]) $q$s,$p1"]) .bar>$2cache"]$s,$p2"]) $q$s{$e0!;content:none!}$13"]) $q,$p1"]) .bar>$2cache"],$p2"]) $q{margin-left:0!}$13"]) .bar{gap:0}$15"]) $2context"]{width:28px!;min-width:28px!;height:28px!;$j0!;gap:0!;$6999px!;$ycenter!;$7$39%,$t;border:1px solid $328%,$828))}$15"]) $2context"]$b{$7$317%,$t;border-color:$348%,$84));box-shadow:0 0 10px -2px $345%,$t}$15"]) .context-ring{transform:scale(1.27)}:host([data-pv-motion="off"]) $u,$9 $u{$cnone!}@media (prefers-reduced-motion:reduce){:host(:not([data-pv-ignore-rm="1"])) $u{$cnone!}}');
const SHADOW_CSS=expCss(':host,*,::before,::after{box-sizing:border-box}:host,.bar,.chip{display:inline-flex;$z}:host{--ch:#dae2f0db;--mu:#94a0b6b8;--f:#eef1f7;--pv-tint:#3186ff;flex:0 0 auto;$w;font:11px/16px Inter,system-ui,-apple-system,"Segoe UI",sans-serif;$v;$rch);user-select:none;z-index:20}$a{--ch:#1e293b;--mu:#475569;--f:#0f172a;--pv-tint:#2563eb;--pv-w1:#d97706;--pv-w2:#dc2626}:host([hidden]),.sub-badge[hidden],:host(:not([data-wide="1"])) .sub-badge,.card[hidden],.footnote[hidden],.footnote:empty,:host([data-layout="blocked"])>.bar{$n}:host([data-layout="blocked"]){position:fixed!;left:-9999px!;top:-9999px!;width:0!;height:0!;$i0!;$j0!;overflow:hidden!;visibility:hidden!;$o!}.bar{gap:2px;$x}$k{$x;white-space:nowrap;gap:3.5px;height:24px;$j0 5px;border:0;$65px;$7transparent;$rch);font:inherit;line-height:16px;$d11px;cursor:pointer;overflow:visible;$v;$cbackground .15s,color .15s}$k$b{$7rgba(255,255,255,.05);$rf)}$a $k$b{$7rgba(15,23,42,.05)}$k strong{$m600}$k[data-warn="1"] strong,dd[data-warn="1"]{$rpv-w1,#f59e0b)}$k[data-warn="2"] strong,dd[data-warn="2"]{$rpv-w2,#f87171)}.chip svg{width:12px;height:12px;stroke:currentColor;stroke-width:1.5;fill:none;$e.75;$x}$k .dim{$rmu);$e.66;$d9.5px}$k :is([data-i18n="cache"],[data-i18n="five"],[data-i18n="week"]){$e.62}$k[data-card="speed"]>span:last-child{$e.66;$d10px}$l :is(.chip[data-card="speed"]>:is(svg,.rounds),.chip[data-card="cache"]>:is(svg:first-child,.cache-total,.dim),.chip[data-card="context"]>.context-label){$n}$l $k:not([hidden])~.chip:not([hidden]){$w;margin-left:6px}$l $k:not([hidden])~.chip:not([hidden])$s{content:"·";$fleft:-4px;top:50%;transform:translate(-50%,-50%);$rmu);$e.32;$o}.sub-badge{$d10px;$e.82;$rprimary,#38bdf8);$m500;margin-right:2px}.context-ring{width:11px;height:11px;$650%;$7conic-gradient(var(--pv-tint,#3186ff) var(--used-angle,36deg),$828) 0);display:inline-block;$w;$x}.context-ring::after{content:"";$finset:2.2px;$650%;$7var(--card,#141720)}$a .context-ring::after{$7var(--card,#f8fafc)}.card{$fright:0;left:auto;bottom:calc(100% + 10px);width:min(304px,calc(100vw - 24px));$j12px 13px;$610px;border:1px solid $822);$7var(--card,#12151ef5);$rforeground,#eef1f7);box-shadow:0 16px 40px rgba(0,0,0,.36);z-index:9999}.card::after{content:"";$fleft:0;right:0;top:100%;height:12px}$14"]) .card{right:-84px;width:min(296px,calc(100vw - 32px))}.heading{display:flex;$z;$yspace-between;gap:6px;$d11px;$m600;margin-bottom:6px}.heading>span:first-child{white-space:nowrap}#context-summary{display:block;$d13px;$m600;margin-bottom:2px}#context-tokens{$i0 0 8px;$d11px;$e.76}.track{height:5px;$6999px;$7$818);overflow:hidden;$i6px 0 10px}.track>i{display:block;height:100%;width:0%;$6999px;$7linear-gradient(90deg,#2563eb,#38bdf8)}dl{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;$i8px 0;$d11px}dt{$e.64}dd{$i0;text-align:right;$m500;$4text-overflow:ellipsis}.footnote{$i6px 0 0;$d10px;$e.58}')+TIER_CSS;

const FB_ROWS={
'zh-CN':'缓存|吞吐速率|首字延迟|最近速率|上下文窗口|当前模型|已用|剩余|代理|5h|周|5h 配额|周配额',
'zh-TW':'快取|吞吐速率|首字延遲|最近速率|上下文視窗|目前模型|已用|剩餘|代理|5h|週|5h 額度|週額度',
en:'Cache|Throughput|TTFT|Latest Rate|Context Window|Active Model|used|free| sub|5h|Wk|5h Quota|Weekly Quota',
ja:'キャッシュ|スループット|初回応答|最新速度|コンテキスト|現在のモデル|使用|残り| サブ|5h|週|5h 枠|週間枠',
ko:'캐시|처리 속도|첫 토큰 지연|최근 속도|컨텍스트 창|현재 모델|사용|여유| 서브|5h|주|5h 할당|주간 할당',
es:'Caché|Rendimiento|TTFT|Velocidad rec.|Ventana de ctx|Modelo activo|usado|libre| sub|5h|Sem|Cuota 5h|Cuota sem.',
fr:'Cache|Débit|TTFT|Dernier débit|Fenêtre ctx|Modèle actif|utilisé|libre| sous|5h|Heb|Quota 5h|Quota hebdo',
de:'Cache|Durchsatz|TTFT|Akt. Rate|Kontextfenster|Aktives Modell|belegt|frei| Sub|5h|W|5h-Kontingent|Wochenkontingent',
tr:'Önbellek|Verim|TTFT|Son Hız|Bağlam|Aktif Model|dolu|boş| alt|5h|Hf|5s Kota|Haftalık Kota',
};
const LANG_M=[[/^(?:yue(?:-|$)|zh-yue|.*cantonese)/,'zh-CN'],[/^(?:zh-(?:tw|hant|hk|mo)|tw$|hant$)/,'zh-TW'],[/^zh/,'zh-CN'],[/^(?:ja|jp|japanese$)/,'ja'],[/^(?:ko|kr|korean$)/,'ko'],[/^(?:es|spanish$)/,'es'],[/^(?:fr|french$)/,'fr'],[/^(?:de|german$)/,'de'],[/^(?:tr|turkish$|türkçe$|turkce$)/,'tr']];
function normFbLang(raw,win){
let v=String(raw||'').trim();
if(!v||v.toLowerCase()==='auto'){const nv=win&&'navigator'in win?win.navigator:(typeof navigator!=='undefined'?navigator:null);v=String(nv?.languages?.[0]||nv?.language||'').trim();}
const s=v.toLowerCase().replace(/_/g,'-');
if(!s||s==='auto')return 'en';
for(const[re,code]of LANG_M)if(re.test(s))return code;
return 'en';
}
const FB_I18N=Object.fromEntries(Object.entries(FB_ROWS).map(([lk,s])=>{
const r=s.split('|');
return[lk,{cache:r[0],speedHeading:r[1],ttft:r[2],latestRate:r[3],ctxHeading:r[4],curModel:r[5],fiveShort:r[9],weekShort:r[10],fiveQuota:r[11],weekQuota:r[12],summary:(p,rem)=>`${p}% ${r[6]} · ${rem}% ${r[7]}`,agents:n=>`${n}${r[8]}`}];
}));

const qEta=r=>{
const ms=typeof r==='number'?(r>1e11?r:r*1e3):Date.parse(r||''),d0=ms-Date.now();
if(!isFin(d0)||d0<=0)return '';
const s=Math.max(1,Math.round(d0/1e3)),d=(s/86400)|0,h=((s%86400)/3600)|0;
return d?`${d}d${h}h`:h?`${h}h${((s%3600)/60)|0}m`:`${Math.max(1,(s/60)|0)}m`;
};
const qWin=b=>{
if(!b||typeof b!=='object'||b.available===false||b.disabled)return null;
if(b.expired)return{r:1,t:b.resetAt??b.resetTime};
const n=+(b.remaining??b.remainingFraction);
return isFin(n)?{r:Math.max(0,Math.min(1,n)),t:b.resetAt??b.resetTime}:null;
};
const hasAvailQWin=g=>!!(qWin(g?.windows?.['5h']||g?.fiveHour)||qWin(g?.windows?.weekly||g?.weekly));
const Q_AR=/argon|wtu/i,Q_CL=/claude|anthropic|gpt|openai/i,Q_GM=/gemini|google/i;
const qKind=g=>{
if(!g||typeof g!=='object')return 'other';
const w=g.windows,m=(s,fb)=>(!fb&&Q_AR.test(s)?'argon':Q_CL.test(s)?'claude':Q_GM.test(s)?'gemini':fb&&Q_AR.test(s)?'argon':'');
return m([g.id,g.groupId,g.name,g.label,g.displayName,w?.['5h']?.id||g.fiveHour?.id,w?.weekly?.id||g.weekly?.id].join(' '))||(g.description&&m(g.description,1))||'other';
};
function chooseQuotaGroupFallback(groups,model){
const list=Array.isArray(groups)?groups.filter(g=>g&&typeof g==='object'):[];
if(!list.length)return null;
const byK=k=>list.find(g=>qKind(g)===k),ms=String(model||'').toLowerCase();
const pick=/argon/.test(ms)?byK('argon')||byK('gemini'):/claude|anthropic|sonnet|opus|haiku|gpt|openai|\bo[134]\b/.test(ms)?byK('claude'):/gemini|carbon|hydrogen|neon|pro|flash/.test(ms)?byK('gemini')||byK('argon'):null;
return pick||list.find(hasAvailQWin)||byK('gemini')||list[0];
}
const qGrp=(gs,m,w)=>{
if(!Array.isArray(gs)||!gs.length)return null;
const uc=w?.__agCsUsageCore;
if(uc?.chooseQuotaGroup)try{const hit=uc.chooseQuotaGroup(gs,m);if(hit)return hit;}catch{}
return chooseQuotaGroupFallback(gs,m);
};

const histHooks=new WeakMap();
function subHistory(w,fn){
const h=w?.history;
if(!h||(!isFn(h.pushState)&&!isFn(h.replaceState)))return null;
let rec=histHooks.get(h);
if(!rec){
const oP=isFn(h.pushState)?h.pushState:null,oR=isFn(h.replaceState)?h.replaceState:null;
rec={oP,oR,wP:null,wR:null,cbs:new Set()};
const emit=()=>{for(const cb of [...rec.cbs])try{cb();}catch{}};
try{
if(oP){rec.wP=function(){const r=oP.apply(this,arguments);emit();return r;};h.pushState=rec.wP;}
if(oR){rec.wR=function(){const r=oR.apply(this,arguments);emit();return r;};h.replaceState=rec.wR;}
}catch{return null;}
histHooks.set(h,rec);
}
rec.cbs.add(fn);
return()=>{
rec.cbs.delete(fn);
if(rec.cbs.size===0){
try{if(rec.oP&&h.pushState===rec.wP)h.pushState=rec.oP;if(rec.oR&&h.replaceState===rec.wR)h.replaceState=rec.oR;}catch{}
histHooks.delete(h);
}
};
}

const fmtTok=n=>!isFin(n)||n<0?'—':n>=1e6?`${(n/1e6).toFixed(1).replace(/\.0$/,'')}M`:n>=1e3?`${Math.round(n/1e3)}K`:String(Math.round(n));
function mk(doc,tag,attrs,kids){
const el=doc.createElement(tag);
if(attrs)for(const[k,v]of Object.entries(attrs)){
if(v==null)continue;
if(k==='text')el.textContent=String(v);else if(k==='cls')el.className=String(v);else if(k==='hidden')el.hidden=!!v;else el.setAttribute(k,String(v));
}
if(kids)for(const c of kids)if(c)el.appendChild(c);
return el;
}

const HOST_ATTRS=Object.freeze({[FA]:'1',[PA]:'true','data-ag-owned':'1','data-ag-no-i18n':'',translate:'no','data-no-translate':'true','data-ag-localization-skip':'true','data-agy-no-translate':'true','data-antigravity-zh-skip':'1'});
const HIDE_PROPS='position:fixed|left:-9999px|top:-9999px|width:1px|height:1px|opacity:0|pointer-events:none|visibility:hidden|overflow:hidden'.split('|').map(s=>s.split(':'));
const FTC=[440,360],BRC=[680,620,530,440,360],BRB=[720,650,560,440,360],WDC=1080,FT_S='.agy-composer-footer,'+TI('input-box-bottom-toolbar'),HC_A='data-hover-card-popup',QMA='data-ag-cs-telemetry-quota';
const stpT=(c,w,cs)=>{let t=c;while(t<cs.length&&w<cs[t])t++;while(t>0&&w>=cs[t-1]+12)t--;return t;};
const SB_S='aside,'+TI('sidebar-split')+'>div:first-child,'+TIs('conversation-row-sidebar|project-header')+',['+HC_A+']';
const IGN_S=TIs('autoscroll-viewport|planner-response-text|agent-response|background-task-command|running-items-card')+',[data-markdown-root],'+SB_S+',[data-op-thought="1"],.ag-prism-thought-overlay,.ag-cs-conv-aura-host,.ag-cs-crab,.ag-cs-prism-rim-cv,.ag-anim-icon,.ag-cs-thinking-spark,[data-agy-hans-ui],#agy-theme-switcher,#agy-theme-menu,#antigravity-quota-widget,#antigravity-translation-audit,#ag-usage-monitor-capsule,#ag-usage-monitor-portal';
const BST=[450,700,900,1100,1400,1800,2200,2500],BSY_S=TIs('input-cancel-button|stop-button|cancel-button|stop-generation-button'),SND_S=TIs('input-send-button|send-button')+','+IB_S+' button[type="submit"]',SLO_S='[id^="typeahead-item-"][role="option"],'+TI('slash-command-menu')+' [role="option"],[role="listbox"] [role="option"]',PT_S=TIs('agy-context-ring-trigger|agy-speed-stats-trigger'),UM_S='#ag-usage-monitor-capsule',CMP_RE=/^\/compact(?:\s|$)/i;
let reqSeq=0;

function createTelemetryController(envOpts){
const gW=()=>(envOpts&&envOpts.window)||(typeof window!=='undefined'?window:globalRoot);
const gD=()=>(envOpts&&envOpts.document)||gW()?.document||null;

let md='auto',qm='compact',wTm=null,rTm=null,pTm=null,swTm=null,bTm=null,bIdx=0,bGen=0,bBase=null,bCid=null,cOff=null,pCmpAt=0,wBsy=false,pxM=false;
let hHost=false,yld=false,lSg='',dAt=0,lHlAt=0;
let dOff=null,pOff=null,wrOff=null,lS=null,mApi=null,mRes=null,sObs=null,hTm=null;
let eLng='',aH=null,wBl=false,pSp=false,bOff=null,bObs=null,eGH=false,lHr='',lUC='';
const PD=new Map(),IF=new Map(),LM=new Map(),IS=new Map(),IH=new WeakMap(),ET=new Map(),SC=new Map(),LS=new WeakMap();

const rRK=w=>{const l=w?.location;return l?`${l.href||''}|${l.pathname||''}|${l.hash||''}`:'';};
const eUC=w=>{const l=w?.location,m=(isStr(l?.pathname)&&l.pathname.match(URE))||(isStr(l?.href)&&l.href.match(URE));return m?m[1]:null;};
const cTs=s=>{const v=s?.speed?.context?.sampledAt;if(isFin(v))return v;const t=Date.parse(v||'');return isFin(t)?t:NaN;};
const pCS=(c,s)=>{
if(!c||!s||typeof s!=='object')return;
const p=SC.get(c);
if(s.connection===LE&&p&&p.connection!==LE)return;
if(p&&p.connection!==LE&&s.connection!==LE){const pt=cTs(p),nt=cTs(s);if(isFin(pt)&&isFin(nt)&&nt<pt)return;}
SC.delete(c);SC.set(c,s);
if(SC.size>LMX)SC.delete(SC.keys().next().value);
};
const gCS=c=>{if(!c||!SC.has(c))return null;const v=SC.get(c);SC.delete(c);SC.set(c,v);return v;};
const iC=(d,e)=>{
if(!e||e.isConnected===false)return false;
if(e.isConnected===true)return true;
if(!e.parentNode&&!e.parentElement)return false;
if(d&&isFn(d.getElementById)&&e.id&&!isFn(d.querySelectorAll)){const b=d.getElementById(e.id);if(b&&b!==e)return false;}
return true;
};
const gPI=()=>{const d=gD();let f=null;for(const it of IS.values()){if(!iC(d,it.host))continue;if(!f)f=it;if(it.host.id===PI)return it;}return f;};
const iCO=it=>!!(it&&((it.xCard&&!it.xCard.hidden)||(it.sCard&&!it.sCard.hidden)));
const actIn=()=>{
const d=gD();
for(const it of IS.values())if(iC(d,it.host)&&iCO(it))return it;
if(aH&&iC(d,aH)){const h=IH.get(aH);if(h)return h;}
const cv=d?.activeElement?.closest?.(CV_S+','+IB_S);
if(cv)for(const it of IS.values())if(iC(d,it.host)&&(cv===it.anc||cv.contains?.(it.anc)))return it;
return gPI();
};
const syPI=()=>{
const d=gD();let p=null;
for(const it of IS.values()){if(!iC(d,it.host))continue;if(!p)p=it;if(it.host.id===PI){p=it;break;}}
for(const it of IS.values()){
if(it===p){if(it.host.id!==PI)sA(it.host,'id',PI);}
else if(it.host.id){rA(it.host,'id');if(it.host.id)it.host.id='';}
}
};

const syH=h=>{
const de=gD()?.documentElement;if(!h||!de)return;
const th=gA(de,AG+'theme');
if(th==='light')setIf(h,PV+'light','1');else if(th==='dark'&&gA(h,PV+'light')==='1')rA(h,PV+'light');
for(const k of['resizing','ignore-rm'])gA(de,AG+k)==='1'?setIf(h,PV+k,'1'):gA(h,PV+k)!==null&&rA(h,PV+k);
};
const syAH=()=>{for(const it of IS.values())syH(it.host);for(const b of fEB(gD()))syH(b);};
const pRA=rec=>{const r=rec?.sr?.getElementById?.('context-ring');if(!r)return;rec.ringTm=cT(rec.ringTm);setIf(r,'data-anim','1');rec.ringTm=stTm(()=>{rec.ringTm=null;rA(r,'data-anim');},320);};
const clrCF=c=>{const s=c?.style;if(s?.removeProperty){s.removeProperty('margin-right');s.removeProperty('max-width');}else if(s){s.marginRight='';s.maxWidth='';}};
const fitC=(it,c)=>{
const s=c?.style;if(!it||!c||c.hidden||!it.host||!s?.setProperty)return;
const hr=it.host.getBoundingClientRect?.();if(!hr||(!hr.width&&!hr.left&&!hr.right))return;
const mr=parseFloat(s.getPropertyValue?.('margin-right'))||0,be=it.host.closest?.(CV_S+',[data-main-content-body],[data-side-panel-body],.surface-composer-card')||it.anc,br=be?.getBoundingClientRect?.();
const w=gW(),vw=Number(w?.innerWidth)||0,hb=!!(br&&br.width>0),minL=mx(8,(hb?br.left:0)+8),maxR=mn(vw>0?vw-8:9e4,(hb?br.right:(vw||9e4))-8);
if(maxR<=minL)return;
const av=rd(mx(200,maxR-minL));s.setProperty('max-width',av+'px','important');
const cr=c.getBoundingClientRect?.(),cw=cr&&cr.width>0?mn(cr.width,av):mn(304,av);
const nL=cr&&cr.width>0?cr.left+mr:hr.right-cw,tL=mx(minL,mn(nL,maxR-cw)),wM=rd(nL-tL);
if(Math.abs(wM)>1)s.setProperty('margin-right',wM+'px','important');else s.removeProperty?.('margin-right');
};
const apT=(rec,force=false)=>{
rec.raf=0;
const d=gD(),ft=md!=='off'&&rec.anc&&iC(d,rec.anc)?rec.anc:null,w=rec.hasPendW?rec.pendW:ft?.getBoundingClientRect?.().width;
rec.pendW=0;rec.hasPendW=false;
if(!ft||!isFin(w)||w<=0)return;
rec.lastW=w;
const pB=rec.lastBarTv,fT=FVS[(rec.curFtTier=stpT(rec.curFtTier,w,FTC))]||'0',bT=TVS[(rec.curBarTier=stpT(rec.curBarTier,w,qm==='both'?BRB:BRC))]||'0',iW=w>=WDC;
if(!force&&fT===rec.lastFtTv&&gA(ft,TA)===fT&&bT===rec.lastBarTv&&iW===rec.lastWide)return;
rec.lastFtTv=fT;rec.lastBarTv=bT;rec.lastWide=iW;setIf(ft,TA,fT);
if(rec.host){
if(gA(rec.host,HA)!=='1'){setIf(rec.host,TA,bT);if(pB&&pB.includes('5')!==bT.includes('5'))pRA(rec);if(iW)setIf(rec.host,'data-wide','1');else if(gA(rec.host,'data-wide')!==null)rA(rec.host,'data-wide');if(rec.xCard&&!rec.xCard.hidden)fitC(rec,rec.xCard);if(rec.sCard&&!rec.sCard.hidden)fitC(rec,rec.sCard);}
return;
}
const ex=fEB(d),lc=ex.filter(b=>b&&(ft.contains?.(b)||b.parentElement===ft));
for(const b of(lc.length?lc:ET.size<=1?ex:[])){
if(!b||gA(b,HA)==='1')continue;
setIf(b,TA,bT);syH(b);
if(b.shadowRoot&&!qS(b.shadowRoot,`style[${TSA}="1"]`))try{const st=d.createElement('style');sA(st,TSA,'1');st.textContent=TIER_CSS;b.shadowRoot.appendChild(st);}catch{}
}
};
const gBus=()=>{const w=gW();return w?.__agDomBus||w?.__agPrismDomBus||null;};
const subMo=(id,root,opt,fn,pri)=>{
const b=gBus(),w=gW();
if(b?.subscribe)return{disconnect:b.subscribe(id,fn,{doc:gD(),win:w,priority:pri,observeOptions:opt})};
if(!isFn(w?.MutationObserver)||!root)return null;
const mo=new w.MutationObserver(fn);try{mo.observe(root,opt);}catch{}return mo;
};
const rEW=e=>(Array.isArray(e?.borderBoxSize)?e.borderBoxSize[0]:e?.borderBoxSize)?.inlineSize??(Array.isArray(e?.contentBoxSize)?e.contentBoxSize[0]:e?.contentBoxSize)?.inlineSize??e?.contentRect?.width;
const scT=(rec,es)=>{
if(es&&typeof es.length==='number'){
let rw=NaN;for(let i=es.length-1;i>=0;i--){const w0=rEW(es[i]);if(isFin(w0)&&w0>=0){rw=w0;break;}}
if(isFin(rw)){rec.pendW=rw;rec.hasPendW=true;}
}else rec.hasPendW=false;
if(!rec.raf&&md!=='off'){const w=gW();if(w?.requestAnimationFrame){let rn=false;const id=w.requestAnimationFrame(()=>{rn=true;apT(rec,false);});rec.raf=rn?0:id;}else apT(rec,false);}
};
const eWR=()=>{const w=gW();if(!wrOff&&w&&isFn(w.addEventListener))wrOff=on(w,'resize',()=>{for(const it of IS.values())scT(it,null);for(const et of ET.values())scT(et,null);},{passive:true});};
const atT=rec=>{
const w=gW();if(!w||!rec?.anc||md==='off')return;
if(!rec.ro){
const b=gBus();
if(b?.observeSize)try{rec.ro={disconnect:b.observeSize(rec.anc,(sz,en)=>scT(rec,[en||{borderBoxSize:[{inlineSize:sz.width}]}]))};}catch{}
else if(isFn(w.ResizeObserver))try{rec.ro=new w.ResizeObserver(es=>scT(rec,es));rec.ro.observe(rec.anc);}catch{}
}
eWR();if(!rec.lastBarTv||!rec.ro)apT(rec,true);
};
const dtT=rec=>{
if(!rec)return;
try{if(rec.raf)gW()?.cancelAnimationFrame?.(rec.raf);rec.ringTm=cT(rec.ringTm);rec.ro?.disconnect?.();rA(rec.anc,TA);if(rec.host)rA(rec.host,'data-wide');}catch{}
Object.assign(rec,{raf:0,ro:null,curFtTier:0,curBarTier:0,pendW:0,hasPendW:false,lastW:0,lastFtTv:'',lastBarTv:'',lastWide:false});
};
const reT=()=>{for(const r of[...IS.values(),...ET.values()]){r.curBarTier=0;if(r.lastW>0){r.pendW=r.lastW;r.hasPendW=true;}apT(r,true);}};
const cET=()=>{for(const et of ET.values())dtT(et);ET.clear();};
const cTr=()=>{
for(const it of IS.values())dtT(it);
cET();try{wrOff?.();}catch{}wrOff=null;
for(const b of qA(gD(),`#${PI},[${PA}],#${BI},[id^="${BI}"],[data-ag-pulse-bar]`)||[])try{rA(b,TA);rA(b,'data-wide');qS(b.shadowRoot,`style[${TSA}="1"]`)?.remove?.();}catch{}
};
const eTO=()=>{
const d=gD();if(!d||md==='off')return;
if(IS.size>0){cET();for(const it of IS.values())atT(it);return;}
const fts=fAn(d,true),fs=new Set(fts);
for(const[anc,et]of ET)if(!fs.has(anc)||!iC(d,anc)){dtT(et);ET.delete(anc);}
for(const ft of fts){let et=ET.get(ft);if(!et)ET.set(ft,et=mkTier(ft,null));atT(et);}
};

const gLm=()=>{const w=gW();return w?(w.__agPrismMetricsLast||=new Map()):LM;};
const pLm=(cid,sn,inc,sig,tr)=>{
if(!sn||typeof sn!=='object'||sn.connection===LE)return;
const tr0=tr||sn.transport||(sn.connection===RP?RP:'');
if(tr0===RP)pxM=true;else if(sn.connection==='live'&&!tr0)pxM=false;
const lm=gLm(),ck=cid||'';lm.delete(ck);
lm.set(ck,{at:N0(),snap:sn,inc:!!inc,sig:isStr(sig)?sig:(isStr(sn.sig)?sn.sig:''),tr:tr0});
if(lm.size>16)lm.delete(lm.keys().next().value);
};
const bHk=()=>{
const w=gW();if(!w)return;
if(!mRes){
mRes=(id,pl)=>{
const it=PD.get(id);if(!it)return;
cT(it.timer);PD.delete(id);
const cache=gLm(),ctx=pl?.quotaContext;
if(ctx&&ctx!==cache.quotaContext){
if(it.context!==cache.quotaContext){it.onSettle?.();it.resolve(eSn());return;}
cache.clear();cache.quotaContext=ctx;
}
if(ctx&&ctx!==lS?.quotaContext){
SC.clear();lS=null;
for(const ins of IS.values())if(ins.snap&&ins.snap.quotaContext!==ctx)apSn(ins,{quotaContext:ctx,groups:[]});
}
let sy=pl,uc=false;
if(pl&&pl.unchanged===true){
if(pl.transport===RP)pxM=true;
const lm=gLm(),ck=it.cid||'',rc=lm.get(ck),pv=rc?.snap||(it.cid&&SC.get(it.cid))||(!it.cid?lS:null);
if(pv&&pv.quotaContext===ctx&&(!rc||rc.sig===pl.sig)){
uc=true;sy=pv;
if(rc){rc.at=N0();if(isStr(pl.sig)&&pl.sig)rc.sig=pl.sig;}else pLm(it.cid,pv,it.inc,pl.sig,pl.transport);
if(it.cid)pCS(it.cid,sy);
if(!lS||!it.cid||actIn()?.cid===it.cid)lS=sy;
}else sy=eSn();
}
if(!uc){
if(sy&&sy.connection!==LE&&(sy.quotaContext||sy.groups?.length>0)){
const pv=(it.cid&&SC.get(it.cid))||(!it.cid?lS:null);
const same=pv?.quotaContext===ctx,ks=same&&!sy.speed&&pv?.speed,kc=same&&!sy.conversations?.length&&pv?.conversations?.length;
sy=ks||kc?{...sy,...(ks?{speed:pv.speed}:{}),...(kc?{conversations:pv.conversations}:{})}:sy;
if(it.cid)pCS(it.cid,sy);
if(!lS||!it.cid||actIn()?.cid===it.cid)lS=sy;
}
if(sy&&sy.connection!==LE)pLm(it.cid,sy,it.inc,pl?.sig,pl?.transport);
}
if((it.syncUi||uc)&&sy&&sy.connection!==LE&&sy.speed?.context&&IS.size>0){
const d=gD(),ml=IS.size>1,nAt=String(sy.speed.context.sampledAt||'');
for(const ins of IS.values()){
if(!iC(d,ins.host))continue;
const lc=dCd(ins.host,ml),oAt=String(ins.snap?.speed?.context?.sampledAt||'');
if((it.cid?(ins.cid===it.cid&&(!lc||lc===it.cid)):(!ml&&!ins.cid))&&ins.snap!==sy&&(ins.snap?.connection===LE||!oAt||!nAt||nAt>=oAt))apSn(ins,sy);
}
}
it.onSettle?.();it.resolve(sy);
};
}
if(w.__agPrismMetricsResolve!==mRes)w.__agPrismMetricsResolve=mRes;
};
const cWt=()=>{wTm=cT(wTm);rTm=cT(rTm);};
const cSw=()=>{swTm=cT(swTm);};
const cBs=()=>{bGen++;bTm=cT(bTm);bIdx=0;bBase=bCid=null;};
const cPl=()=>{pTm=cT(pTm);};
const clCW=()=>{try{cOff?.();}catch{}cOff=null;pCmpAt=0;wBsy=false;};
const iBl=()=>{const d=gD();return!!(d?.hidden||gA(d?.documentElement,AG+'win-blur')==='1'||wBl);};
const rdQm=()=>{const a=gA(gD()?.documentElement,QMA);return a==='both'?'both':a==='compact'?'compact':'';};
const cBl=()=>{try{bOff?.();bObs?.disconnect?.();}catch{}bOff=bObs=null;wBl=pSp=false;};
const aOp=()=>{for(const it of IS.values())if(iCO(it))return true;return false;};
const gPM=()=>(aOp()||hBs(gD()))?2800:(pxM?6000:5000);
const sPl=()=>{
cPl();if(IS.size===0||md==='off')return;
if(iBl()){pSp=true;return;}
pSp=false;pTm=stTm(()=>{pTm=null;if(IS.size===0||md==='off')return;if(iBl()){pSp=true;return;}void refresh({poll:true}).finally(()=>{if(IS.size&&md!=='off'&&!iBl()&&pTm===null)sPl();});},gPM());
};
const syBl=r=>{
if(IS.size===0||md==='off'){cPl();cBs();pSp=false;return;}
if(iBl()){pSp=true;cPl();cBs();return;}
const w=pSp;pSp=false;if(pTm===null)sPl();if(w&&r)void refresh();
};
const eBl=()=>{
const w=gW(),d=gD();if(!w||!d)return;
if(!bOff&&isFn(w.addEventListener)){
const u=[on(w,'blur',()=>{wBl=true;syBl(false);}),on(w,'focus',()=>{wBl=false;syBl(true);}),on(d,'visibilitychange',()=>{if(!gD()?.hidden)wBl=false;syBl(!gD()?.hidden);})];
bOff=()=>{for(const f of u)f();};
}
if(!bObs&&d.documentElement)try{bObs=subMo('pulse-blur',d.documentElement,{childList:false,subtree:false,attributes:true,attributeFilter:[AG+'win-blur',QMA,AG+'theme',AG+'resizing',AG+'ignore-rm']},()=>{const b=gA(gD()?.documentElement,AG+'win-blur')==='1';if(!b)wBl=false;syBl(!b);syAH();const q=rdQm();if(q&&q!==qm){qm=q;for(const it of IS.values())if(it.snap||lS)apSn(it,it.snap||lS);reT();}},'high');}catch{}
};
const cSt=()=>{cSw();hTm=cT(hTm);try{sObs?.disconnect?.();pOff?.();}catch{}sObs=pOff=null;cTr();};
const isVisH=e=>{for(let c=e;c&&(c.nodeType==null||c.nodeType===1);c=c.parentElement)if(c.hidden||c.inert||c.hasAttribute?.('hidden')||c.hasAttribute?.('inert')||gA(c,'aria-hidden')==='true'||c.style?.display==='none'||c.style?.visibility==='hidden')return false;return!!e;};
const HS='.agy-home,'+TI('home-greeting'),isConv=(d,w,anc)=>{
if(!d||anc?.closest?.('.agy-home'))return false;
const h=qS(d,HS);if(h&&(isVisH(h)||[...qA(d,HS)||[]].some(e=>e!==h&&isVisH(e))))return false;
const pn=w?.location?.pathname;
return!(isStr(pn)&&pn&&!/\/c\/[0-9a-f-]{8,}/i.test(pn)&&!qS(d,CV_S)&&!anc?.closest?.(CID_S)&&!qS(d,CID_S));
};
const fEB=d=>{
if(!d)return[];
const s=new Set(),a=e=>{if(e&&(e.id===BI||String(e.id||'').startsWith(BI)||gA(e,'data-ag-pulse-bar')==='true'))s.add(e);};
try{for(const e of qA(d,`#${BI},[id^="${BI}"],[data-ag-pulse-bar="true"]`)||[])a(e);}catch{}
a(d.getElementById?.(BI));return[...s];
};
const pOr=d=>{
const lv=new Set();for(const it of IS.values())lv.add(it.host);
for(const e of qA(d,`[${FA}="1"],#${PI},[${PA}]`)||[])if(!lv.has(e))try{e.remove();}catch{}
};
const uEx=(d,b,aB=false)=>!!(b&&gA(b,FA)!=='1'&&iC(d,b)&&gA(b,HA)!=='1'&&gA(b,'data-layout')!=='blocked'&&b.hidden!==true&&b.style?.display!=='none'&&(aB||!d?.body||(b.parentElement!==d.body&&b.parentNode!==d.body))&&!b.closest?.('.agy-home'));
const hEx=(bs,kC=false)=>{
const w=gW(),d=gD();if(!w||!d||(!kC&&!isConv(d,w)))return false;
let sD=false;
for(const b of bs||fEB(d)){
if(!b||gA(b,FA)==='1'||!iC(d,b)||gA(b,HA)==='1')continue;
if(uEx(d,b)){dAt=0;return true;}
sD=true;
}
for(const e of qAll(d,PT_S))if(uEx(d,e)){dAt=0;return true;}
for(const e of qAll(d,UM_S))if(uEx(d,e,true)){dAt=0;return true;}
if(sD)return false;
const sg=[w.__agPulseRuntimeOwner?String(w.__agPulseRuntimeOwner):'',w.__agPulseRuntimeBridge?'b':'',w.__agPulseInlineInstalled&&!eGH?'1':'',w.agPulseHost&&!w.agPulseHost.__prismFallback?'h':''].join('|');
if(sg!=='|||'){const nw=N0();if(sg!==lSg){lSg=sg;dAt=nw;return true;}if(!dAt)dAt=nw;return nw-dAt<GM;}
lSg='';dAt=0;return false;
};
const sEx=()=>{
if(eGH){eGH=false;const w=gW();if(w&&!w.__agPulseDispose)w.__agPulseInlineInstalled=false;}
for(const b of fEB(gD()))if(b&&gA(b,HA)==='1'){
rA(b,HA);const s=b.style;
if(s){if(isFn(s.removeProperty)){s.removeProperty('display');for(const[p]of HIDE_PROPS)s.removeProperty(p);}else s.opacity=s.position=s.pointerEvents='';}
}
};
const hdEx=(dE=false)=>{
if(dE){const w=gW();if(w){try{w.__agPulseDispose?.();}catch{}w.__agPulseInlineInstalled=true;eGH=true;}}
for(const b of fEB(gD()))if(b&&gA(b,FA)!=='1'){
sA(b,HA,'1');const s=b.style;
if(s){s.removeProperty?.('display');if(isFn(s.setProperty))for(const[p,v]of HIDE_PROPS)s.setProperty(p,v,'important');else Object.assign(s,{position:'fixed',left:'-9999px',opacity:'0',pointerEvents:'none'});}
}
};
const eBr=()=>{const w=gW();if(!w)return;bHk();if(!mApi)mApi={__prismOwned:true,getMetrics:i=>rSF(i?.conversationId||'__bridge',i,null,true),getLatestSnapshot:()=>lS};w.__agPrismMetricsBridge=mApi;};
const rmH=()=>{const w=gW();if(hHost&&w?.agPulseHost?.__prismFallback)delete w.agPulseHost;hHost=false;};
const eHs=()=>{
const w=gW();if(!w)return;eBr();
if(!w.agPulseHost||!isFn(w.agPulseHost.getMetrics)){
w.agPulseHost={__prismFallback:true,getMetrics:i=>rSF(i?.conversationId||'__host',i,null,true),getLatestSnapshot:()=>lS,getPreferences:()=>Promise.resolve({language:rCL()}),setPreferences:v=>Promise.resolve(v||{}),report:()=>{}};
hHost=true;
}
};
const cHv=it=>{if(it){it.hOpenTm=cT(it.hOpenTm);it.hCloseTm=cT(it.hCloseTm);}};
const dIn=(it,nb=true)=>{
if(!it)return;cHv(it);it.pinned=null;it.hoverOpen=false;dtT(it);
try{if(it.xCard)it.xCard.hidden=true;if(it.sCard)it.sCard.hidden=true;if(nb)emitB(gW(),{event:'dispose',host:it.host});}catch{}
try{it.host.remove();}catch{}
if(aH===it.host)aH=null;
IH.delete(it.host);IS.delete(it.anc);
};
const uFb=(kB=false)=>{
cWt();cSw();cBs();cPl();clCW();cBl();
if(dOff){try{dOff();}catch{}dOff=null;}
if(!kB){cSt();for(const it of PD.values()){cT(it.timer);it.onSettle?.();it.resolve(null);}PD.clear();IF.clear();rmH();}
const n=IS.size;for(const it of[...IS.values()])dIn(it,false);
if(n)emitB(gW(),{event:'dispose'});
pOr(gD());aH=null;
};

const dCd=(n,ml=false)=>{
try{
const c=gA(n?.closest?.(CID_S),CID_A);if(c&&GRE.test(c))return c;
const cv=n?.closest?.(CV_S),cc=gA(cv,CID_A)||gA(qS(cv,CID_S),CID_A);if(cc&&GRE.test(cc))return cc;
if(!ml){const u=eUC(gW());if(u)return u;}
return null;
}catch{return null;}
};
const eSn=(n=null)=>{
const d=gD(),sc=n?.closest?.(CV_S)||d,nw=N0(),c=sc?LS.get(sc):null;
if(c&&nw-c.at<5000)return c.snap;
let model='Gemini 4',ch=0;
try{
const tr=qS(sc,MS_S)||qS(d,MS_S),lb=gA(tr,'aria-label')||tr?.textContent?.trim();if(lb)model=lb;
const vw=sc&&sc!==d?sc:qS(d,CV_S),ts=qA(vw,'[data-testid="planner-response-text"],[data-testid="agent-response"],[data-testid="user-message-bubble"]');
if(ts?.length>0){const k=mn(4,ts.length);let s=0;for(let i=ts.length-k;i<ts.length;i++)s+=(ts[i].textContent||'').length;ch=rd((s/k)*ts.length);}
else if(isStr(vw?.textContent))ch=vw.textContent.length;
}catch{}
const maxTokens=512000,usedTokens=mx(4200,mn(maxTokens,rd(ch/3.2)+8400));
const snap={connection:LE,speed:{model,tps:null,latestTps:null,ttftSeconds:null,rounds:0,cacheHitRate:null,totalTokens:usedTokens,context:{model,usedTokens,maxTokens,usedFraction:mn(.98,usedTokens/maxTokens),sampledAt:nw}},groups:[]};
if(sc)LS.set(sc,{at:nw,snap});
return snap;
};
const gFb=(c,sc)=>(c&&SC.get(c))||(!c&&lS)||eSn(sc);
const rSn=(inp,scN=null,onS=null,sUi=false)=>{
const w=gW();bHk();
const si=inp&&typeof inp==='object'?{...inp}:{};if(si.usageSync)delete si.usageSync;if('maxAgeMs'in si)delete si.maxAgeMs;
const cid=isStr(si[CK])?si[CK]:null,inc=si[IK]!==false,fb=()=>gFb(cid,scN);
if(!si.force&&!si.freshContext&&!si.quotaRefresh&&!si.includeUsage&&!isStr(si.lastSig)){
const lr=gLm().get(cid||'');
si.lastSig=lr&&lr.sig&&lr.snap&&(!inc||lr.inc)?lr.sig:'';
if(si.lastSig)si.quotaContext=lr.snap.quotaContext;
}
if(w&&isFn(w[MB])){
return new Promise(resolve=>{
if(PD.size>=mx(8,IS.size*3)){onS?.();resolve(fb());return;}
const id=++reqSeq,timer=setTimeout(()=>{PD.delete(id);onS?.();resolve(fb());},si.force||si.quotaRefresh?10000:4500);
PD.set(id,{resolve,timer,cid,context:gLm().quotaContext,onSettle:onS,syncUi:sUi,inc});
try{w[MB](JSON.stringify({id,input:si}));}
catch{cT(timer);PD.delete(id);onS?.();resolve(fb());}
});
}
onS?.();return Promise.resolve(eSn(scN));
};
const gSf=()=>{const w=gW();return w?(w.__agPrismMetricsInflight||=new Map()):IF;};
const rSF=(key,inp,scN,sUi=false)=>{
const by=!!(inp?.force||inp?.freshContext||inp?.quotaRefresh),sf=gSf(),cid=isStr(inp?.[CK])?inp[CK]:'',inc=inp?.[IK]!==false;
const k0=cid+':0',k1=cid+':1',rk=cid?(inc?k1:k0):`${key}:${inc?1:0}`;
if(!by){
const mA=isFin(inp?.maxAgeMs)&&inp.maxAgeMs>0?inp.maxAgeMs:0;
if(mA){const lr=gLm().get(cid||'');if(lr&&lr.snap&&lr.snap.connection!==LE&&(!inc||lr.inc)&&N0()-lr.at<mA)return Promise.resolve(lr.snap);}
const hk=sf.has(k1)?k1:(!inc&&sf.has(k0))?k0:sf.has(rk)?rk:'',h=hk&&sf.get(hk);
if(h)return new Promise(r=>{
let d=0,tm=null,fin=(v,dl)=>{if(d)return;d=1;cT(tm);if(dl&&sf.get(hk)===h)sf.delete(hk);r(v||gFb(cid,scN));};
tm=stTm(()=>fin(0,1),4600);
Promise.resolve(h).then(v=>fin(v,!v),()=>fin(0,1));
});
}
let st=false,p=null;
const dn=()=>{if(st)return;st=true;if(p&&sf.get(rk)===p)sf.delete(rk);};
p=rSn(inp,scN,dn,sUi);
if(!st){sf.set(rk,p);p.finally(dn);}
return p;
};

const rCL=()=>{const a=gA(gD()?.documentElement,AG+'lang');return normFbLang((a&&a!=='auto'?a:'')||(eLng&&eLng!=='auto'?eLng:''),gW());};
const gStr=()=>FB_I18N[rCL()]||FB_I18N.en;
const sLb=sr=>{
if(!sr)return;const t=gStr(),ns=qA(sr,'[data-fb-i18n]')||[];
for(let i=0;i<ns.length;i++){const k=gA(ns[i],'data-fb-i18n');if(k&&isStr(t[k])&&ns[i].textContent!==t[k])ns[i].textContent=t[k];}
};
const apSn=(it,sn)=>{
if(!it?.sr||!it.host)return;
it.pAt=N0();
if(sn&&typeof sn==='object'){
it.snap=sn;if(it.cid)pCS(it.cid,sn);
const act=actIn();if(!lS||!act||act===it)lS=sn;
}
const sr=it.sr,fbEl=it.host,sp=sn?.speed||{},ctx=sp.context||{},gE=id=>sr.getElementById(id),sT=(id,v)=>{const e=gE(id),s=String(v);if(e&&e.textContent!==s)e.textContent=s;},wLvl=(e,r)=>{r<=.15?sA(e,DW,'2'):r<=.35?sA(e,DW,'1'):rA(e,DW);};
const mT=ctx.maxTokens>0?ctx.maxTokens:512000,uf=isFin(ctx.usedFraction)?mx(0,mn(1,ctx.usedFraction)):.04,uT=isFin(ctx.usedTokens)?ctx.usedTokens:rd(uf*mT),pct=rd(uf*100);
const model=ctx.model||sp.model||'Antigravity Model',tot=sp.taskUsage?.total?.totalTokens??sp.tokens?.totalTokens??sp.cache?.totalTokens??sp.totalTokens??0,hit=isFin(sp.cache?.hitRate)?sp.cache.hitRate:sp.cacheHitRate,subs=Number(sp.taskUsage?.subagents||0);
if(sn?.collection?.state==='processing')sA(fbEl,'data-collection','processing');else rA(fbEl,'data-collection');
const t=gStr();sLb(sr);
sT('rounds',sp.rounds>0?`${sp.rounds}r`:'—');sT('tps',isFin(sp.tps)&&sp.tps>0?sp.tps.toFixed(1):'—');
sT('cache-total',`${fmtTok(tot>0?tot:uT)} tok`);sT('cache-rate',isFin(hit)?`${(hit*100).toFixed(1)}%`:'—');
const sb=gE('subagent-badge');if(sb){if(subs>0){sb.hidden=false;const bt=t.agents(subs);if(sb.textContent!==bt)sb.textContent=bt;}else sb.hidden=true;}
sT('context-percent',`${pct}%`);sT('ttft',isFin(sp.ttftSeconds)?`${sp.ttftSeconds.toFixed(2)}s`:'—');
sT('latest-rate',isFin(sp.latestTps)?`${sp.latestTps.toFixed(1)} tok/s`:'—');
sT('context-summary',t.summary(pct,mx(0,100-pct)));sT('context-tokens',`${fmtTok(uT)} / ${fmtTok(mT)} tok`);sT('context-model',model);
const nE=gE('context-note');if(nE){nE.hidden=true;if(nE.textContent)nE.textContent='';}
const fl=gE('context-fill');if(fl?.style)fl.style.width=`${pct}%`;
gE('context-ring')?.style?.setProperty?.('--used-angle',`${rd(uf*360)}deg`);
const qGs=Array.isArray(sn?.groups)&&(sn.groups.length||sn.connection!==LE)?(it.lastGroups=sn.groups):it.lastGroups;
const g=qGrp(qGs,model,gW()),gn=g?.name||g?.id||'',w5=qWin(g?.windows?.['5h']||g?.fiveHour),wW=qWin(g?.windows?.weekly||g?.weekly);
let s5=!!w5,sW=!!wW;if(qm!=='both'&&w5&&wW){if(wW.r<w5.r)s5=false;else sW=false;}
const setQ=(chip,id,w0,lbl,vis)=>{
if(!chip)return;
if(!w0){chip.hidden=true;rA(chip,DW);rA(chip,'title');sT(id,'—');return;}
const p=rd(w0.r*100),e=qEta(w0.t);
chip.hidden=!vis;sT(id,`${p}%`);wLvl(chip,w0.r);sA(chip,'title',`${gn?gn+' · ':''}${lbl} ${p}%${e?` (${e})`:''}`);
};
setQ(it.fChip,'five-balance',w5,t.fiveShort,s5);setQ(it.wChip,'week-balance',wW,t.weekShort,sW);
if(!s5&&!sW)sA(fbEl,'data-no-q','1');else rA(fbEl,'data-no-q');
sA(fbEl,'data-quota-mode',qm);
for(const[id,w0]of[['context-five-quota',w5],['context-week-quota',wW]]){
const el=gE(id);if(!el)continue;
if(!w0){if(el.textContent!=='—')el.textContent='—';rA(el,DW);continue;}
const p=rd(w0.r*100),e=qEta(w0.t),txt=`${p}%${e?` · ${e}`:''}`;
if(el.textContent!==txt)el.textContent=txt;wLvl(el,w0.r);
}
const sR=isFin(sp.tps)&&sp.tps>0?`${sp.tps.toFixed(1)} tok/s`:isFin(sp.latestTps)&&sp.latestTps>0?`${sp.latestTps.toFixed(1)} tok/s`:'',sF=isFin(sp.ttftSeconds)?`TTFT ${sp.ttftSeconds.toFixed(2)}s`:'';
sT('context-speed',sR&&sF?`${sR} · ${sF}`:sR||sF||'—');
const cH=isFin(hit)?`${(hit*100).toFixed(1)}%`:'',cS=subs>0?t.agents(subs):'';
sT('context-cache',cH&&cS?`${cH} · ${cS}`:cH||cS||'—');
emitB(gW(),{event:'render',data:sn,host:fbEl,[CK]:it.cid});
};

const HA_S='.agy-home,aside,'+TI('conversation-list-sidebar')+','+TI('conversation-row-sidebar')+',[hidden],[inert]';
const iHA=e=>!e||e.hidden===true||e.style?.display==='none'||!!e.closest?.(HA_S);
const iTW=p=>{if(!p)return true;const c=String(p.className||'').trim();return!!(c&&/\bmin-w-0\b/.test(c)&&!/\b(?:flex|inline-flex|agy-composer-footer)\b/.test(c));};
const fAn=(d,kC=false)=>{
if(!d)return[];const w=gW();if(!kC&&!isConv(d,w))return[];
const out=[],sn=new Set(),bm=new Map(),iF=e=>/\bagy-composer-footer\b/.test(String(e.className||''));
for(const ft of qAll(d,FT_S)){
if(!ft||sn.has(ft)||iHA(ft)||(!kC&&!isConv(d,w,ft)))continue;
const bx=ft.closest?.(IB_S)||null;
if(bx){const pv=bm.get(bx);if(pv){if(iF(ft)&&!iF(pv)){const i=out.indexOf(pv);if(i>=0)out[i]=ft;sn.delete(pv);sn.add(ft);bm.set(bx,ft);}continue;}bm.set(bx,ft);}
sn.add(ft);out.push(ft);
}
if(out.length)return out;
for(const mb of qAll(d,MS_S)){const a=mb?.parentElement;if(a&&!sn.has(a)&&!iHA(mb)&&!iTW(a)&&(kC||isConv(d,w,mb))){sn.add(a);out.push(a);}}
return out;
};
const hAA=(d,kC=false)=>{
if(!d)return false;const w=gW();if(!kC&&!isConv(d,w))return false;
const ft=qS(d,FT_S);if(ft&&!iHA(ft)&&(kC||isConv(d,w,ft)))return true;
const mb=qS(d,MS_S),a=mb?.parentElement;return!!(a&&!iHA(mb)&&!iTW(a)&&(kC||isConv(d,w,mb)));
};
const sIn=(anc,el)=>{
if(!anc||!el)return false;const k=anc.children||[];
if(/\bagy-composer-footer\b/.test(String(anc.className||''))&&k.length>=2&&isFn(anc.insertBefore)){const l=k[k.length-1];if(l&&l!==el){anc.insertBefore(el,l);return true;}}
anc.appendChild(el);return true;
};

const aCh=it=>[it.fChip,it.wChip,it.cChip,it.sChip,it.xChip];
const clC=(it,nt=false)=>{
if(!it)return false;cHv(it);it.pinned=null;it.hoverOpen=false;
if((!it.xCard||it.xCard.hidden)&&(!it.sCard||it.sCard.hidden))return false;
if(it.xCard){it.xCard.hidden=true;clrCF(it.xCard);}if(it.sCard){it.sCard.hidden=true;clrCF(it.sCard);}
for(const c of aCh(it))sA(c,AE_A,'false');
if(nt)emitB(gW(),{event:'card',host:it.host,open:false});
if(pTm!==null)sPl();
return true;
};
const opC=(it,cd,b,pn)=>{
if(!it||!cd)return;cHv(it);aH=it.host;
for(const o of IS.values())if(o!==it)clC(o,false);
it.sCard.hidden=it.xCard.hidden=true;
for(const c of aCh(it))sA(c,AE_A,'false');
cd.hidden=false;if(b)sA(b,AE_A,'true');
it.pinned=pn?cd:null;it.hoverOpen=!pn;fitC(it,cd);void rIn(it);
emitB(gW(),{event:'card',host:it.host,open:true,data:it.snap||lS});
const rf=gW()?.requestAnimationFrame;isFn(rf)?rf(()=>fitC(it,cd)):stTm(()=>fitC(it,cd),0);
if(pTm!==null)sPl();
};
const eDC=d=>{if(!dOff&&d&&isFn(d.addEventListener))dOff=on(d,'click',ev=>{for(const it of IS.values())if(ev?.target!==it.host&&!it.host.contains?.(ev?.target))clC(it,true);});};
const iSR=(it,rC,rG,ml)=>{
if(IS.get(it.anc)!==it||!iC(gD(),it.host)||rG!==it.reqGen)return true;
if(rC&&it.cid&&it.cid!==rC)return true;
const lc=dCd(it.host,ml);return!!(rC&&lc&&lc!==rC);
};
const rIn=async it=>{
const d=gD();if(!it||!d||!iC(d,it.host)||md==='off')return null;
const ml=IS.size>1,cid=dCd(it.host,ml);
if(cid!==it.cid){it.cid=cid;it.reqGen++;}
const rg=it.reqGen,sn=await rSF(cid||`__inst_${rg}`,{[CK]:cid,force:false,[IK]:iCO(it)},it.host);
if(!iSR(it,cid,rg,ml)&&!(sn&&sn===it.snap&&it.pAt&&N0()-it.pAt<30000))apSn(it,sn);
return sn;
};

const cBI=(d,anc)=>{
const E=(t,a,k)=>mk(d,t,a,k),host=E('div',HOST_ATTRS);
if(!isFn(host.attachShadow))return null;
const sr=host.attachShadow({mode:'open'});sr.appendChild(E('style',{text:SHADOW_CSS}));
const t0=gStr(),btn=(c,k,ex)=>E('button',{type:'button',cls:'chip','data-card':c,...ex},k),dl=rows=>E('dl',null,rows.flatMap(([k,id])=>[E('dt',{'data-fb-i18n':k,text:t0[k]}),E('dd',{id,text:'—'})]));
const qChip=(k,k2,id)=>btn(k,[E('span',{'data-i18n':k,'data-fb-i18n':k2,text:t0[k2]}),E('strong',{id,text:'—'})],{[AE_A]:'false',hidden:true});
const fChip=qChip('five','fiveShort','five-balance'),wChip=qChip('week','weekShort','week-balance'),
sChip=btn('speed',[E('span',{cls:'rounds dim',id:'rounds',text:'—'}),E('strong',{id:'tps',text:'—'}),E('span',{cls:'dim',text:'tok/s'})]),
cChip=btn('cache',[E('span',{cls:'cache-total',id:'cache-total',text:'—'}),E('span',{cls:'sub-badge',id:'subagent-badge',hidden:true,text:''}),E('span',{cls:'dim',text:'·'}),E('span',{'data-i18n':'cache','data-fb-i18n':'cache',text:t0.cache}),E('strong',{id:'cache-rate',text:'—'})],{[AE_A]:'false'}),
xChip=btn('context',[E('span',{cls:'context-ring',id:'context-ring'}),E('span',{cls:'context-label dim','data-i18n':'contextShort',text:'Ctx'}),E('strong',{id:'context-percent',text:'0%'})],{[AE_A]:'false'}),
sCard=E('section',{cls:'card',id:'speed-card',hidden:true},[E('div',{cls:'heading'},[E('span',{'data-fb-i18n':'speedHeading',text:t0.speedHeading})]),dl([['ttft','ttft'],['latestRate','latest-rate']])]),
xCard=E('section',{cls:'card context-card',id:'context-card',hidden:true},[E('div',{cls:'heading'},[E('span',{'data-fb-i18n':'ctxHeading',text:t0.ctxHeading})]),E('strong',{id:'context-summary',text:t0.summary(0,100)}),E('p',{id:'context-tokens',text:'— / 512K tok'}),E('div',{cls:'track',id:'context-track'},[E('i',{id:'context-fill'})]),dl([['curModel','context-model'],['fiveQuota','context-five-quota'],['weekQuota','context-week-quota'],['speedHeading','context-speed'],['cache','context-cache']]),E('p',{cls:'footnote',id:'context-note',hidden:true,text:''})]);
sr.appendChild(E('div',{cls:'bar'},[fChip,wChip,sChip,cChip,xChip]));sr.appendChild(sCard);sr.appendChild(xCard);

const it={...mkTier(anc,host),sr,fChip,wChip,sChip,cChip,xChip,sCard,xCard,pinned:null,hoverOpen:false,hOpenTm:null,hCloseTm:null,cid:null,snap:null,lastGroups:null,reqGen:0};
const mA=()=>{aH=host;};on(host,'pointerdown',mA);on(host,'focusin',mA);
const tg=(cd,b)=>{if(!cd.hidden&&it.pinned===cd)clC(it,true);else opC(it,cd,b,true);};
const oE=b=>{it.hCloseTm=cT(it.hCloseTm);if(!it.pinned&&xCard.hidden&&it.hOpenTm===null&&md!=='off')it.hOpenTm=stTm(()=>{it.hOpenTm=null;if(md!=='off'&&iC(gD(),it.host)&&!it.pinned&&xCard.hidden)opC(it,xCard,b,false);},HOM);};
const oL=()=>{it.hOpenTm=cT(it.hOpenTm);if(!it.pinned&&it.hoverOpen&&!xCard.hidden&&it.hCloseTm===null)it.hCloseTm=stTm(()=>{it.hCloseTm=null;if(!it.pinned&&it.hoverOpen&&!xCard.hidden)clC(it,true);},HCM);};
const oCE=()=>{it.hCloseTm=cT(it.hCloseTm);};
const oCD=()=>{if(it.hoverOpen&&!xCard.hidden){cHv(it);it.pinned=xCard;it.hoverOpen=false;}};
for(const c of aCh(it)){for(const ev of['pointerenter','mouseenter'])on(c,ev,()=>oE(c));for(const ev of['pointerleave','mouseleave'])on(c,ev,oL);on(c,'click',e=>{e?.stopPropagation?.();tg(c===sChip?sCard:xCard,c);});}
for(const ev of['pointerenter','mouseenter'])on(xCard,ev,oCE);for(const ev of['pointerleave','mouseleave'])on(xCard,ev,oL);on(xCard,'pointerdown',oCD);on(xCard,'click',()=>stTm(()=>fitC(it,xCard),0));

sIn(anc,host);IS.set(anc,it);IH.set(host,it);syH(host);atT(it);
const iCid=dCd(host,IS.size>1);
if(iCid){it.cid=iCid;const c=gCS(iCid);if(c)apSn(it,c);}
return it;
};

const recB=d=>{
const w=gW();if(!d||!w)return{mounted:false,added:[],reseated:[]};
const ancs=fAn(d,true),aS=new Set(ancs);
for(const[a,it]of[...IS.entries()])if(!aS.has(a)||!iC(d,a))dIn(it,true);
const added=[],reseated=[];
for(const a of ancs){
const ex=IS.get(a);
if(ex){if(!iC(d,ex.host)||ex.host.parentElement!==a)try{sIn(a,ex.host);reseated.push(ex);}catch{}atT(ex);}
else{const cr=cBI(d,a);if(cr)added.push(cr);}
}
syPI();pOr(d);
if(IS.size){cET();eDC(d);enCW(d);yld=false;}else{if(dOff){try{dOff();}catch{}dOff=null;}clCW();cBs();cPl();}
for(const x of added)emitB(w,{event:'mount',host:x.host});
for(const x of reseated)emitB(w,{event:'mount',host:x.host});
return{mounted:IS.size>0,added,reseated};
};

const iHP=e=>{
if(!e||e.tagName==='BODY'||e.tagName==='HTML')return false;
const h=(n,k)=>!!n?.hasAttribute?.(k),f=e.firstElementChild;
return h(e,HC_A)||h(f,HC_A)||h(f?.firstElementChild,HC_A)||(h(e,'data-base-ui-portal')&&!!qS(e,'['+HC_A+']'));
};
const ignNd=t=>{const e=t?.nodeType===1?t:t?.parentElement;return!!(e&&(iHP(e)||(e.closest&&!e.closest(FT_S)&&e.closest(IGN_S))));};
const aChg=d=>{
const a=fAn(d,true);if(a.length!==IS.size)return true;
for(const x of a){const it=IS.get(x);if(!it||!iC(d,it.host)||it.host.parentElement!==x)return true;}
return false;
};

const rBT=n=>{const b=n?.closest?.(IB_S),ed=(b&&qS(b,'[contenteditable="true"],textarea,input'))||n;return String(ed?.value??ed?.innerText??ed?.textContent??'').replace(/\u200B/g,'').trim();};
const hBs=d=>{const e=qS(d,BSY_S);return!!(e&&e.hidden!==true&&e.style?.display!=='none');};
const iCD=(b,s)=>{
const x=s?.speed?.context;if(!x||s?.connection===LE)return false;
const u=isFin(x.usedTokens)?x.usedTokens:null,f=isFin(x.usedFraction)?x.usedFraction:null,c=!!(x.compacted||x.estimatedAfterCompaction);
return(c&&(!b||!b.c||(u!==null&&b.u!==null&&u<b.u*.85)))||(b&&b.u>0&&u!==null&&u<b.u*.72)||!!(b&&b.f>.15&&f!==null&&f<b.f-.12);
};
const armB=(sc=null,cH=null,ds=null)=>{
if(md==='off'||iBl()||!IS.size)return false;
const b=sc?gBV(sc):null,ins=(b&&IH.get(b))||actIn();
const cid=(isStr(cH)&&GRE.test(cH)?cH:null)||dCd(sc||ins?.host,IS.size>1)||ins?.cid||null;
const p=ins?.snap?.speed?.context||(cid&&SC.get(cid)?.speed?.context)||lS?.speed?.context,sq=ds?.length?ds:BST;
cBs();const gn=bGen;bCid=cid;
bBase=p?{u:isFin(p.usedTokens)?p.usedTokens:null,f:isFin(p.usedFraction)?p.usedFraction:null,c:!!(p.compacted||p.estimatedAfterCompaction)}:null;
const tk=()=>{
if(gn!==bGen)return;
bTm=null;if(md==='off'||iBl()||!IS.size)return cBs();
const tg=bCid;
void refresh({immediate:true,freshContext:true,cascadeId:tg}).then(s=>{
if(gn!==bGen||bCid!==tg)return;
if(iCD(bBase,s)||bIdx>=sq.length)return cBs();
bTm=stTm(tk,sq[bIdx++]);
}).catch(()=>{if(gn===bGen)cBs();});
};
bTm=stTm(tk,sq[bIdx++]);return true;
};
const enCW=d=>{
const w=gW();if(cOff||!d||md==='off')return;
wBsy=hBs(d);
const hP=()=>pCmpAt&&N0()-pCmpAt<4000;
const u=[
on(d,'keydown',ev=>{if(md!=='off'&&ev?.key==='Enter'&&!ev.shiftKey&&!ev.ctrlKey&&!ev.altKey&&!ev.metaKey&&!ev.isComposing){const t=ev.target;if(t?.closest?.(IB_S+',[contenteditable="true"],textarea')){const x=rBT(t);if(CMP_RE.test(x)||(hP()&&(!x||CMP_RE.test(x)))){pCmpAt=0;armB(t);}}}},true),
on(d,'click',ev=>{const t=ev?.target;if(md==='off'||!t?.closest)return;const o=t.closest(SLO_S);if(o&&/^\s*\/?compact(?:\s|$)/i.test(String(o.textContent||''))){pCmpAt=N0();armB(t,null,[700,1100,1500,2000]);return;}const b=t.closest(SND_S);if(b&&(CMP_RE.test(rBT(b))||hP())){pCmpAt=0;armB(b);}},true),
on(w,'ag-prism:compact',ev=>{if(md!=='off')armB(null,ev?.detail?.conversationId||null,ev?.detail?.delays||null);}),
];
cOff=()=>{for(const f of u)f();};
};

const sSR=tC=>{cPl();cSw();cBs();swTm=stTm(()=>{swTm=null;if(md!=='off'&&IS.size)void refresh({immediate:true,cascadeId:tC}).finally(()=>{if(IS.size&&md!=='off'&&!iBl())sPl();});},SWM);};
const chkSw=(d,w,fR=false)=>{
const cH=rRK(w),uC=cH!==lHr,cU=eUC(w),uU=!!(cU&&cU!==lUC);
if(uC)lHr=cH;if(cU)lUC=cU;
if(!IS.size)return false;
const ml=IS.size>1;let sw=false,tC=null;
for(const it of IS.values()){
if(!iC(d,it.host))continue;
const nC=!ml&&(fR||uU)&&cU?cU:dCd(it.host,ml);
if(nC!==it.cid){sw=true;tC=nC;it.cid=nC;it.reqGen++;const c=nC?gCS(nC):null;if(c)apSn(it,c);}
else if(fR&&uC){sw=true;tC=nC;it.reqGen++;}
}
if(sw)sSR(tC);
return sw;
};

const clrH=(f,u)=>{yld=false;if(u||IS.size)uFb(true);if(md==='auto')sEx();else if(md!=='off')hdEx(f);};
const eSO=()=>{
const w=gW(),d=gD();if(!w||!d||md==='off')return;
if(!lHr)lHr=rRK(w);if(!lUC)lUC=eUC(w)||'';
const rH=()=>{
hTm=null;lHlAt=N0();if(md==='off')return;
const dc=gD(),wn=gW();if(!dc||!wn)return;
if(!isConv(dc,wn)){clrH(false,0);return;}
if(md==='on')hdEx(true);else{sEx();if(hEx(null,true)){yld=true;if(IS.size)uFb(true);eTO();return;}}
if(IS.size){const r=recB(dc),sw=chkSw(dc,wn,false);if(r.added.length&&!sw)void refresh();else if(IS.size)eTO();}
else if((md==='on'||wTm===null)&&fAn(dc,true).length)mFb();
};
const sH=(f=false)=>{if(md!=='off'&&hTm===null)hTm=stTm(rH,f||N0()-lHlAt>=180?45:180);};
if(!sObs&&(d.body||d.documentElement)){
sObs=subMo('pulse-seat',d.body||d.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:[CID_A]},rs=>{
if(md==='off')return;
if(Array.isArray(rs)&&rs.length){
const iA=l=>{if(l)for(let j=0;j<l.length;j++)if(!ignNd(l[j]))return false;return true;};
let rl=false;
for(const r of rs){const a=r?.addedNodes,rm=r?.removedNodes;if(r?.type==='attributes'&&r?.attributeName===CID_A){rl=true;break;}if(ignNd(r?.target)||(((a?.length||0)+(rm?.length||0))&&iA(a)&&iA(rm)))continue;rl=true;break;}
if(!rl)return;
}
const inC=isConv(d,w);let bs=null;
const gB=()=>bs||(bs=fEB(d)),vB=b=>b&&gA(b,HA)!=='1';
if(!inC){if(IS.size||gB().some(md==='auto'?b=>b&&gA(b,HA)==='1':vB))sH(true);return;}
if(IS.size){
if(md==='auto'&&hEx(gB(),true)){sH(true);return;}
const nB=hBs(d);
if(wBsy&&!nB){wBsy=false;armB(null,null,[180,650,1100]);}else wBsy=nB;
const sw=chkSw(d,w,false);if(aChg(d)){sH(sw);return;}if(sw)return;
}else if(wTm===null&&!hEx(gB(),true)&&hAA(d,true)){sH(true);return;}
if(hTm!==null)return;
const eMT=gB().some(b=>vB(b)&&b.shadowRoot&&!qS(b.shadowRoot,`style[${TSA}="1"]`));
let dE=false;for(const a of ET.keys())if(!iC(d,a)){dE=true;break;}
if(dE||eMT||(md==='on'&&gB().some(b=>vB(b)&&gA(b,FA)!=='1')))sH(false);
},'low');
}
if(!pOff){
const oR=()=>{if(md==='off')return;const dc=gD(),wn=gW();if(!dc||!wn)return;if(!isConv(dc,wn)||!IS.size){sH(true);return;}chkSw(dc,wn,true);if(aChg(dc))sH(true);};
const os=[isFn(w.addEventListener)?on(w,'popstate',oR):null,isFn(w.addEventListener)?on(w,'hashchange',oR):null,subHistory(w,oR)].filter(Boolean);
if(os.length)pOff=()=>{for(const f of os)try{f();}catch{}};
}
};

async function refresh(opts){
const w=gW(),d=gD();
if(!envOpts&&w?.__agPrismTelemetry&&w.__agPrismTelemetry!==api){uFb();return null;}
if(!isConv(d,w)){clrH(false,1);return null;}
if(md==='on')hdEx(true);else{sEx();if(hEx(null,true)){yld=true;uFb(true);eTO();return null;}}
if(md!=='off'&&(IS.size||((md==='on'||!hEx(null,true))&&wTm===null&&fAn(d,true).length)))recB(d);
if(!IS.size)return null;
if(opts?.immediate)cSw();
eTO();
const lv=[...IS.values()].filter(it=>iC(d,it.host));if(!lv.length)return null;
wBsy=hBs(d);
const ml=lv.length>1,fc0=!!opts?.force,fc=!!opts?.freshContext,iP=!!opts?.poll,hC=!ml&&isStr(opts?.cascadeId)&&GRE.test(opts.cascadeId)?opts.cascadeId:null;
const rBK=new Map(),pl=[];
for(let i=0;i<lv.length;i++){
const it=lv[i],nC=hC||dCd(it.host,ml);
if(nC!==it.cid){it.cid=nC;it.reqGen++;const c=nC?gCS(nC):null;if(c)apSn(it,c);}
else if(fc)it.reqGen++;
const key=it.cid||`__pane_${i}`,op=iCO(it);
pl.push({it,rC:it.cid,rG:it.reqGen,key});
if(!rBK.has(key))rBK.set(key,rSF(key,{[CK]:it.cid,force:fc0,[IK]:op,...(fc?{freshContext:true}:{}),...(iP&&!fc0&&!fc?{maxAgeMs:(op||wBsy)?2400:4500}:{})},it.host));
}
const sns=new Map();
await Promise.all([...rBK.entries()].map(async([k,p])=>{sns.set(k,await p);}));
let aS=null;const act=actIn();
for(let i=0;i<pl.length;i++){
const{it,rC,rG,key}=pl[i],sn=sns.get(key)||null;
if(iSR(it,rC,rG,ml))continue;
if(!(sn&&sn===it.snap&&it.pAt&&N0()-it.pAt<30000))apSn(it,sn);
if(it===act||(!act&&i===0))aS=sn;
}
return aS??lS;
}

function mFb(){
const w=gW(),d=gD();
if(!w||!d||(typeof d.attachShadow==='undefined'&&!isFn(d.createElement)))return false;
if(!envOpts&&w.__agPrismTelemetry&&w.__agPrismTelemetry!==api){uFb();return false;}
if(md==='off')return false;
if(!isConv(d,w)){clrH(false,1);eSO();return false;}
if(md==='on')hdEx(true);else if(hEx(null,true)){yld=true;uFb(true);eSO();return false;}
const r=recB(d);eSO();if(!r.mounted)return false;
eHs();eTO();eBl();lHr=rRK(w);lUC=eUC(w)||'';
if(r.added.length||pTm===null){void refresh();sPl();}
return true;
}

const getBars=()=>{const d=gD(),o=[];for(const it of IS.values())if(iC(d,it.host))o.push(it.host);return o;};
const gBV=n=>{
const d=gD();if(!n||!d)return null;
const x=IH.get(n);if(x&&iC(d,x.host))return x.host;
const s=CV_S+','+IB_S+',.agy-composer-footer',cv=n.matches?.(s)?n:n.closest?.(s);
if(cv){
for(const it of IS.values())if(iC(d,it.host)&&(cv===it.anc||cv.contains?.(it.anc)||it.anc.contains?.(cv)))return it.host;
const ex=qS(cv,`#${BI},[data-ag-pulse-bar="true"]`);if(ex&&uEx(d,ex))return ex;
}
return null;
};
const setActiveBar=t=>{
const d=gD();if(!t){aH=null;return null;}
const h=IH.has(t)?t:gBV(t);if(!h||!iC(d,h))return null;
aH=h;emitB(gW(),{event:'focus',host:h,data:IH.get(h)?.snap||lS});return h;
};
const getSnapshotForBar=x=>{
if(!x)return actIn()?.snap||lS;
if(isStr(x))return SC.get(x)||lS;
const it=IH.get(x)||IH.get(gBV(x));
return it?.snap||(it?.cid&&SC.get(it.cid))||lS;
};
const getState=()=>{
const d=gD();let n=0;for(const it of IS.values())if(iC(d,it.host))n++;
const m=n>0,bl=iBl();if(m&&bl&&pTm!==null){pSp=true;cPl();}
return{mode:md,quotaMode:qm,mountedFallback:m,mountedCount:n,waitingForExternal:wTm!==null,yieldedToExternal:!!(md==='auto'&&(yld||hEx())),hasExternal:hEx(),pollSuspended:!!(m&&(pSp||bl)),pollIntervalMs:m&&pTm!==null?gPM():0};
};

function sync(cfg){
if(cfg&&isStr(cfg.language)&&cfg.language)eLng=cfg.language.trim().toLowerCase()==='auto'?'':normFbLang(cfg.language,gW());
const pQm=qm;
if(cfg&&Object.hasOwn(cfg,'telemetryQuotaMode'))qm=cfg.telemetryQuotaMode==='both'?'both':'compact';
else{const a=rdQm();if(a)qm=a;}
const raw=cfg?.telemetryModule;md=raw==='on'||raw==='off'?raw:'auto';
if(IS.size&&md!=='off')for(const it of IS.values()){sLb(it.sr);if(it.snap||lS)apSn(it,it.snap||lS);}
if(qm!==pQm&&md!=='off'&&(IS.size||ET.size))reT();
if(md==='off'){yld=false;uFb();hdEx();return getState();}
eBr();eSO();
const d=gD(),w=gW();
if(!isConv(d,w)){clrH(false,1);eHs();return getState();}
if(md==='on'){yld=false;cWt();hdEx(true);eHs();mFb();return getState();}
sEx();
if(hEx()){
yld=true;uFb(true);eHs();eTO();
if(dAt>0&&rTm===null)rTm=stTm(()=>{rTm=null;if(md!=='off'&&!hEx())mFb();},GM+60);
return getState();
}
if(IS.size){recB(d);if(IS.size)return getState();}
if(fEB(d).some(b=>b&&gA(b,FA)!=='1'&&iC(d,b)&&!uEx(d,b))){cWt();mFb();return getState();}
if(wTm===null)wTm=stTm(wTD,isFin(cfg?.__fallbackDelayMs)&&cfg.__fallbackDelayMs>=0?cfg.__fallbackDelayMs:WM);
return getState();
}
function wTD(){
wTm=null;if(md!=='auto')return;
if(!isConv(gD(),gW())){clrH(false,1);return;}
if(hEx()){yld=true;uFb(true);eHs();eTO();return;}
mFb();
}
function destroy(){
cWt();cSw();cBs();clCW();cSt();uFb();sEx();SC.clear();IF.clear();LM.clear();
const w=gW();if(w){w.__agPrismMetricsLast?.clear?.();if(mApi&&w.__agPrismMetricsBridge===mApi)delete w.__agPrismMetricsBridge;if(mRes&&w.__agPrismMetricsResolve===mRes)delete w.__agPrismMetricsResolve;}
yld=false;lSg='';dAt=0;lS=null;lHr='';lUC='';pxM=false;
}

const notifyCompact=(cid=null,delays=null)=>armB(null,cid,delays);
const api={BAR_ID:BI,PRISM_BAR_ID:PI,PRISM_BAR_ATTR:PA,FALLBACK_ATTR:FA,METRICS_BINDING:MB,sync,destroy,refresh,notifyCompact,qKind,chooseQuotaGroupFallback,getLatestSnapshot:()=>actIn()?.snap||lS,getSnapshotForBar,getBars,getPrimaryBar:()=>gPI()?.host||null,getActiveBar:()=>actIn()?.host||null,setActiveBar,getBarForView:gBV,getState,createTelemetryController};
return api;
}

return createTelemetryController();
});

/**
 * patches/prism-vial/adapter.js - fork-side adapter for the vendored
 * Obsidian Prism context vial (slice C).
 *
 * Upstream: RMvdesi/obsidian-prism @ bf64fdc (v1.0.9-beta.2), GPL-3.0-only.
 * Vendored files in this bundle (verbatim, only a fork header added):
 * vial-core.js, capsule-skin.js, pulse-vial-bridge.js,
 * inline-fallback.js — the whole upstream Channel 13 ("Telemetry Bar &
 * Physical Vial", src/channels/registry.cjs files list, in that order).
 * The Node sidecar server (vendor/pulse-dashboard/sidecars/panel/*.mjs)
 * is NOT vendored and NOT fetched: in-page code never sees it upstream
 * either — the desktop host injects results via agPulseHost.getMetrics
 * or the __agPrismMetricsCall string bridge.
 *
 * DATA SOURCE (the work of this slice — decided on evidence, 2026-12-01):
 * there is NO native metrics bridge on Android. Evidence:
 *   - this fork's web/main.js contains zero occurrences of agPulseHost,
 *     __agPrismMetrics*, context-tokens or context-percent (the only
 *     hits are inside the vendored prism-picker files themselves, which
 *     read those testids optionally);
 *   - the fork's bridge.core.js exposes no usage/quota data
 *     (window.__agBridgeCore is transport/config only);
 *   - no Java/Kotlin side exists that could serve getMetrics, and
 *     inventing quota numbers from network traffic would be fabrication.
 * So this slice ships on the vendored inline-fallback's LOCAL-ESTIMATE
 * mode: the fallback itself installs window.agPulseHost.__prismFallback
 * (getMetrics backed by its own resolver) and
 * window.__agPrismMetricsResolve/Bridge, and the vial bridge's first
 * data priority (agPulseHost.getMetrics, 1,800 ms timeout, retry once
 * on error) resolves through it to the local estimate:
 *   model from the model-trigger aria-label (default 'Gemini 4'),
 *   usedTokens from the last 4 message bubbles (chars/3.2 + 8,400,
 *   clamped 4,200-512,000, maxTokens 512,000), tps/ttft null,
 *   connection 'local-estimate', cached 5 s.
 * LOCAL-ESTIMATE IS DEMO-ONLY: it fabricates usage from DOM char
 * counts. It is NOT real quota, NOT real context usage, and must never
 * be presented as such — probe().dataSource reports 'local-estimate'
 * and the PR body says so prominently. If a real host ever provides
 * agPulseHost.getMetrics (or __agPrismMetricsCall), the bridge prefers
 * it automatically (external snapshots win over local-estimate, cached
 * in window.__agPrismMetricsLast) — no adapter change needed.
 * The bridge's other fallbacks stay as upstream: a hanging host times
 * out at 1,800 ms (retry once on error, 600 ms) and degrades to the
 * fallback metrics bridge; a hanging __agPrismMetricsCall times out at
 * 4.5 s (10 s forced) and resolves to local-estimate.
 *
 * MOUNT ORDER (upstream ui-runtime.js ensurePulseBridge, mirrored):
 * the vial attaches INTO the telemetry bar's shadow DOM (the bridge
 * looks up #context-card inside the bar host's shadowRoot and mounts
 * the 96x220 canvas there), so the adapter syncs the telemetry bar
 * FIRST (__agPrismTelemetry.sync, mode 'on' = mount our own bar
 * immediately — no external bar exists on Android, and 'auto' would
 * wait 1,500 ms + 3,500 ms grace for one), then mounts the bridge via
 * __agCsPulseVialBridge.mountPulseVialBridge({ win, doc }). The bridge
 * re-attaches on its own poll ticks if the bar is not there yet (e.g.
 * the user is on the home screen, not a conversation), and its poll
 * loop keeps retrying until a conversation view appears.
 * Anchor: the bridge positions the vial container against
 * .surface-composer-card / [data-testid="agent-input-box"] — the
 * composer; agent-input-box exists 1x in this fork's web/main.js.
 * The fallback bar mounts only on conversation pages (its isConv:
 * pathname /c/<uuid> or a [data-testid="conversation-view"] present;
 * conversation-view exists 4x in web/main.js).
 * The vial CANVAS mounts only when the context card is OPEN
 * (upstream pt() returns early while the card is hidden): the bar is
 * a compact strip until the user taps a chip, which opens the card
 * (pinned) and the bridge paints the canvas into it on its next poll
 * tick. probe().cardOpen reports this; the tablet test must tap the
 * bar first or there is no vial to see.
 * The fork has no ui-runtime sync loop calling syncTelemetry() on
 * every render, and the bundles run before React renders the
 * conversation — so a vial enabled at load would never mount if the
 * adapter only ran once. A lightweight MutationObserver (same shape
 * as touch_model_menu's #root observer) re-syncs when the DOM
 * changes: at most one recovery attempt per second while down, and a
 * bar-presence verification every 5 s while up.
 *
 * GATING (default OFF — the local-estimate caveat decides it: fake
 * quota numbers must not appear unasked): the vial mounts only when
 * enabled by one of, in precedence order:
 *   - window.__AG_PRISM_VIAL__ === true, or
 *   - localStorage 'ag_prism_vial' === 'true' | '1', or
 *   - the shared Prism config telemetryModule !== 'off'
 *     (__agPrism.getConfig().telemetryModule, slice A foundation).
 * localStorage 'false' | '0' explicitly disables even if the config
 * says otherwise. The slice-A kill-switch also kills this slice:
 * window.__AG_PRISM__ === false or localStorage 'ag_prism_enabled'
 * === 'false' | '0' means the vial never mounts. setEnabled() writes
 * the localStorage flag and mirrors into __agPrism.setConfig() when
 * slice A is present (telemetryModule 'auto' when on, 'off' when off —
 * 'auto' is the upstream default; the adapter forces 'on' only for the
 * immediate bar sync at mount time). When disabled, this bundle
 * injects NOTHING: no bar host, no vial canvas, no document listeners
 * from the bridge, no __agCsPulseBridgeInst, no fallback agPulseHost.
 * (The vendored module globals __agVialCore / __agPrismCapsuleSkin /
 * __agCsPulseVialBridge / __agPrismTelemetry load with the bundle, as
 * the picker's module globals do when it is off — they mount nothing.)
 * Re-enable by clearing the off-ramp and reloading, or live via
 * __agPrismVial.setEnabled(true) / __agPrism.setConfig(
 * { telemetryModule: 'auto' }).
 *
 * MOTION: the bridge reads the data-ag-cs-motion attribute slice A
 * sets (motionLevel) plus prefers-reduced-motion, and passes
 * reduceMotion to vial-core's mountPhysicalWaterVial; WebGL2 is tried
 * first with the 2D canvas fallback + context-loss swap (per the
 * mapping). The dedicated __agPrismReducedMotion guard ships with
 * slice D (reduced-motion-guard.js); until then the bridge falls back
 * to matchMedia directly, which is correct.
 *
 * Wiring into slice A: the vial reads the data-ag-cs-* attributes and
 * __agPrism.getState().cfg that PR #19 provides, and reuses the
 * loader's notifyPrismVial() hook (theme sync re-syncs the vial,
 * theme destroy tears it down). This bundle duplicates nothing; if
 * slice A was killed, the vial still mounts on its own flag but with
 * default theming.
 */
'use strict';

if (window.__agPrismVial && window.__agPrismVial.__installed) {
  return;
}

var PRISM_VIAL_VERSION = '1.0.9-beta.2+fork-c1';
var PRISM_VIAL_KEY = 'ag_prism_vial';

/* Slice-A kill-switch, mirrored: if the theme core is killed, the
 * vial (a Prism slice) is killed too. */
var PRISM_VIAL_KILLED = false;
try {
  if (window.__AG_PRISM__ === false) PRISM_VIAL_KILLED = true;
} catch (e) { /* ignore */ }
try {
  var _vialEnabledStored = window.localStorage && window.localStorage.getItem('ag_prism_enabled');
  if (_vialEnabledStored === 'false' || _vialEnabledStored === '0') PRISM_VIAL_KILLED = true;
} catch (e) { /* ignore */ }

var VIAL_STATE = {
  installed: false,
  bridge: null,
  telemetry: null,
  /* True once mountPrismVial has seen the bar host in the DOM. The
   * observer below re-verifies it every 5 s and clears it when the
   * bar is gone, so a removed bar recovers instead of staying stale. */
  barSeen: false,
  /* Re-entrancy guard (same shape as the picker's): a destroy that
   * syncs slice A must not re-mount the vial mid-destroy. While
   * destroying is true, syncPrismVial() is a no-op; a later explicit
   * install()/sync() re-mounts normally. */
  destroying: false
};

var doc = null;
try { doc = window.document || null; } catch (e) { /* ignore */ }

/* The fork has no ui-runtime sync loop calling syncTelemetry() on
 * every render, and the bundles run before React renders the
 * conversation — so a vial enabled at load would never mount if the
 * adapter only ran once. A lightweight MutationObserver (same shape
 * as touch_model_menu's #root observer) re-syncs when the DOM
 * changes: at most one recovery attempt per second while down, and a
 * bar-presence verification every 5 s while up; between those the
 * callback is only timestamp/flag checks. */
var VIAL_OBSERVER = null;
var VIAL_LAST_RECOVER_AT = 0;
var VIAL_LAST_VERIFY_AT = 0;

function onVialDomChanged() {
  try {
    if (!VIAL_STATE.installed || VIAL_STATE.destroying) return;
    if (!isPrismVialEnabled()) return;
    var now = Date.now();
    if (VIAL_STATE.bridge && VIAL_STATE.barSeen) {
      if (now - VIAL_LAST_VERIFY_AT < 5000) return;
      VIAL_LAST_VERIFY_AT = now;
      if (findVialBarHost()) return;
      VIAL_STATE.barSeen = false;
    }
    if (now - VIAL_LAST_RECOVER_AT < 1000) return;
    VIAL_LAST_RECOVER_AT = now;
    syncPrismVial();
  } catch (e) { /* ignore */ }
}

function armVialObserver() {
  if (VIAL_OBSERVER || !window.MutationObserver || !doc) return;
  try {
    VIAL_OBSERVER = new MutationObserver(function () { onVialDomChanged(); });
    var root = doc.body || doc.documentElement;
    VIAL_OBSERVER.observe(root, { childList: true, subtree: true });
  } catch (e) {
    VIAL_OBSERVER = null;
  }
}

function disarmVialObserver() {
  try {
    if (VIAL_OBSERVER) VIAL_OBSERVER.disconnect();
  } catch (e) { /* ignore */ }
  VIAL_OBSERVER = null;
}

function isPrismVialEnabled() {
  if (PRISM_VIAL_KILLED) return false;
  try {
    if (window.__AG_PRISM_VIAL__ === true) return true;
  } catch (e) { /* ignore */ }
  try {
    if (window.localStorage) {
      var v = window.localStorage.getItem(PRISM_VIAL_KEY);
      if (v === 'true' || v === '1') return true;
      if (v === 'false' || v === '0') return false;
    }
  } catch (e) { /* ignore */ }
  try {
    if (window.__agPrism && typeof window.__agPrism.getConfig === 'function') {
      if (window.__agPrism.getConfig().telemetryModule !== 'off') return true;
    }
  } catch (e) { /* ignore */ }
  return false;
}

/* Keep the shared config and the flag from disagreeing (the picker
 * does the same in setEnabled). This matters beyond tidiness: the
 * bridge idles itself when data-ag-cs-telemetry is 'off' (its tZ()),
 * and slice A sets that attribute from the shared config — so a vial
 * enabled by the localStorage flag alone, with the config still
 * 'off', would mount a bridge that never attaches. Mirroring here
 * (enabled -> 'auto', explicit flag 'false' -> 'off') makes the attr
 * follow the effective state. setConfig only syncs when the value
 * changes, so the notify->sync re-entry below terminates. */
function mirrorVialConfig() {
  try {
    var prism = window.__agPrism;
    if (!prism || typeof prism.getConfig !== 'function' || typeof prism.setConfig !== 'function') return;
    var cfgVal = prism.getConfig().telemetryModule;
    if (isPrismVialEnabled()) {
      if (cfgVal === 'off') prism.setConfig({ telemetryModule: 'auto' });
      return;
    }
    var flag = null;
    try {
      flag = window.localStorage ? window.localStorage.getItem(PRISM_VIAL_KEY) : null;
    } catch (e) { /* ignore */ }
    if ((flag === 'false' || flag === '0') && cfgVal !== 'off') {
      prism.setConfig({ telemetryModule: 'off' });
    }
  } catch (e) { /* ignore */ }
}

function getPrismTelemetry() {
  try {
    var tel = window.__agPrismTelemetry;
    if (tel && typeof tel.sync === 'function') return tel;
  } catch (e) { /* ignore */ }
  return null;
}

/* The bar host the fallback mounts: [data-ag-prism-fallback="1"] (its
 * host carries no id; the bridge finds it by that attribute too). */
function findVialBarHost() {
  try {
    if (!window.document || !window.document.querySelector) return null;
    return window.document.querySelector(
      '#ag-pulse-status-bar,[data-ag-prism-pulse-bar],[data-ag-prism-fallback="1"]');
  } catch (e) {
    return null;
  }
}

function findVialCanvas() {
  var host = findVialBarHost();
  try {
    if (host && host.shadowRoot && typeof host.shadowRoot.querySelector === 'function') {
      var inShadow = host.shadowRoot.querySelector('canvas[data-vial-canvas="true"]');
      if (inShadow) return inShadow;
    }
  } catch (e) { /* ignore */ }
  try {
    if (window.document && window.document.querySelector) {
      return window.document.querySelector('canvas[data-vial-canvas="true"]');
    }
  } catch (e) { /* ignore */ }
  return null;
}

function mountPrismVial() {
  var tel = getPrismTelemetry();
  if (!tel) return false;
  /* 1. Telemetry bar FIRST: the vial attaches into its shadow DOM.
   * Mode 'on' mounts our own bar immediately (no external bar exists
   * on Android; 'auto' would wait 1,500 ms + 3,500 ms grace for one).
   * The shared config keeps the user's 'auto'/'on' value; only this
   * sync call forces 'on'. Runs on every mount attempt (cheap when
   * the bar already exists: sync re-uses it). */
  try {
    tel.sync({ telemetryModule: 'on' });
  } catch (e) { /* ignore */ }
  VIAL_STATE.barSeen = !!findVialBarHost();
  if (VIAL_STATE.bridge) return true;
  /* 2. Vial bridge (mounts the 96x220 canvas via __agVialCore; its
   * poll loop re-attaches when the bar/conversation appears). */
  var mod = null;
  try {
    mod = window.__agCsPulseVialBridge || null;
  } catch (e) { /* ignore */ }
  if (!mod || typeof mod.mountPulseVialBridge !== 'function') return false;
  var inst = null;
  try {
    inst = mod.mountPulseVialBridge({ win: window, doc: window.document });
  } catch (e) {
    inst = null;
  }
  if (!inst || typeof inst.destroy !== 'function') return false;
  VIAL_STATE.bridge = inst;
  VIAL_STATE.telemetry = tel;
  return true;
}

function destroyPrismVialController() {
  var br = VIAL_STATE.bridge;
  VIAL_STATE.bridge = null;
  VIAL_STATE.barSeen = false;
  if (br) {
    VIAL_STATE.destroying = true;
    try {
      if (typeof br.destroy === 'function') br.destroy();
    } catch (e) { /* ignore */ }
    VIAL_STATE.destroying = false;
  }
  var tel = VIAL_STATE.telemetry;
  VIAL_STATE.telemetry = null;
  if (tel) {
    try {
      if (typeof tel.destroy === 'function') tel.destroy();
    } catch (e) { /* ignore */ }
  }
  /* Belt-and-braces: upstream's Ch13 teardown also removes fallback
   * bar hosts; run it again in case the telemetry destroy died
   * mid-teardown (the bridge destroy already removed its own DOM). */
  try {
    if (window.document && window.document.querySelectorAll) {
      var hosts = window.document.querySelectorAll('[data-ag-prism-fallback="1"]');
      for (var i = 0; i < hosts.length; i++) {
        try {
          if (hosts[i].parentNode && typeof hosts[i].parentNode.removeChild === 'function') {
            hosts[i].parentNode.removeChild(hosts[i]);
          } else if (typeof hosts[i].remove === 'function') {
            hosts[i].remove();
          }
        } catch (e2) { /* ignore */ }
      }
    }
  } catch (e) { /* ignore */ }
}

function installPrismVial() {
  if (PRISM_VIAL_KILLED) return false;
  if (VIAL_STATE.installed) return true;
  VIAL_STATE.installed = true;
  armVialObserver();
  if (isPrismVialEnabled()) {
    mirrorVialConfig();
    mountPrismVial();
  }
  return true;
}

function syncPrismVial() {
  if (PRISM_VIAL_KILLED || !VIAL_STATE.installed) return false;
  /* Re-entrancy guard (see VIAL_STATE.destroying): never re-mount
   * mid-destroy. */
  if (VIAL_STATE.destroying) return false;
  if (isPrismVialEnabled()) {
    /* Mirror first: the bridge idles on data-ag-cs-telemetry 'off',
     * which slice A sets from the shared config (see
     * mirrorVialConfig). */
    mirrorVialConfig();
    /* Already up (bridge + bar present): light refresh only — the
     * bridge re-reads the data-ag-cs-* attrs and re-attaches if the
     * bar moved. Otherwise mount (which re-syncs the bar first). */
    if (VIAL_STATE.bridge && findVialBarHost()) {
      try {
        var br0 = VIAL_STATE.bridge;
        if (br0 && typeof br0.sync === 'function') br0.sync();
      } catch (e) { /* ignore */ }
      return true;
    }
    if (!mountPrismVial()) return false;
    /* Refresh the bridge after the app renders or the theme
     * changes (slice A calls us on every sync): the bridge re-reads
     * the data-ag-cs-* attrs and re-attaches if the bar moved. */
    try {
      var br = VIAL_STATE.bridge;
      if (br && typeof br.sync === 'function') br.sync();
    } catch (e) { /* ignore */ }
    return true;
  }
  mirrorVialConfig();
  if (VIAL_STATE.bridge || VIAL_STATE.telemetry) destroyPrismVialController();
  return false;
}

function setPrismVialEnabled(on) {
  var want = on === true || on === 'on' || on === '1' || on === 1;
  try {
    if (window.localStorage) {
      window.localStorage.setItem(PRISM_VIAL_KEY, want ? 'true' : 'false');
    }
  } catch (e) { /* ignore */ }
  /* Mirror into the shared Prism config so
   * __agPrism.getConfig().telemetryModule and the flag never disagree
   * (slice A persists ag_prism_config). 'auto' is the upstream
   * default for "on"; the adapter forces 'on' only for the immediate
   * bar sync at mount time. */
  try {
    if (window.__agPrism && typeof window.__agPrism.setConfig === 'function') {
      window.__agPrism.setConfig({ telemetryModule: want ? 'auto' : 'off' });
    }
  } catch (e) { /* ignore */ }
  return syncPrismVial();
}

function destroyPrismVial() {
  destroyPrismVialController();
  disarmVialObserver();
  VIAL_STATE.installed = false;
}

/* What feeds the vial right now? 'external' = a real host snapshot
 * (agPulseHost.getMetrics / __agPrismMetricsCall) is cached in
 * __agPrismMetricsLast with a non-local-estimate connection;
 * 'local-estimate' = the fallback's DOM-char-count estimate;
 * 'none' = no snapshot yet. */
function probePrismVialDataSource() {
  try {
    var last = window.__agPrismMetricsLast;
    if (last && typeof last.forEach === 'function') {
      var found = null;
      last.forEach(function (entry) {
        if (found) return;
        var snap = entry && entry.snap;
        if (snap && snap.connection && snap.connection !== 'local-estimate') found = snap.connection;
      });
      if (found) return 'external';
    } else if (last && typeof last.get === 'function') {
      /* Map-like without forEach in a minimal host: check values. */
      try {
        var vals = last.values ? last.values() : null;
        if (vals) {
          var it = vals.next ? vals.next() : null;
          while (it && !it.done) {
            var s2 = it.value && it.value.snap;
            if (s2 && s2.connection && s2.connection !== 'local-estimate') return 'external';
            it = vals.next();
          }
        }
      } catch (e) { /* ignore */ }
    }
  } catch (e) { /* ignore */ }
  try {
    var tel = window.__agPrismTelemetry;
    if (tel && typeof tel.getLatestSnapshot === 'function') {
      var snap = tel.getLatestSnapshot();
      if (snap && snap.connection) return snap.connection === 'local-estimate' ? 'local-estimate' : 'external';
      if (snap) return 'local-estimate';
    }
  } catch (e) { /* ignore */ }
  return 'none';
}

function getPrismVialDebug() {
  var br = VIAL_STATE.bridge;
  if (br && typeof br.getDebugState === 'function') {
    try { return br.getDebugState(); } catch (e) { /* ignore */ }
  }
  return null;
}

function getPrismVialSnapshot() {
  try {
    var tel = window.__agPrismTelemetry;
    if (tel && typeof tel.getLatestSnapshot === 'function') return tel.getLatestSnapshot();
  } catch (e) { /* ignore */ }
  return null;
}

function probePrismVial() {
  var dbg = getPrismVialDebug();
  var snap = getPrismVialSnapshot();
  var canvas = findVialCanvas();
  return {
    installed: VIAL_STATE.installed,
    enabled: isPrismVialEnabled(),
    killed: PRISM_VIAL_KILLED,
    version: PRISM_VIAL_VERSION,
    telemetryModule: isPrismVialEnabled() ? 'on' : 'off',
    mounted: !!VIAL_STATE.bridge,
    bar: !!findVialBarHost(),
    observer: !!VIAL_OBSERVER,
    vialCanvas: !!canvas,
    vialCanvasSize: canvas ? (canvas.getAttribute('width') + 'x' + canvas.getAttribute('height')) : null,
    /* dataSource is the honest label: 'local-estimate' means the
     * numbers are fabricated from DOM char counts (demo-only, NOT
     * real quota). Never present them as real usage. */
    dataSource: probePrismVialDataSource(),
    snapshotConnection: snap && snap.connection ? snap.connection : null,
    /* The vial paints the bridge's ingested model, which wins over
     * the bar's own snapshot when a real host is present. */
    snapshotModel: (dbg && dbg.model) || (snap && snap.speed && snap.speed.model) || null,
    usedFraction: dbg && typeof dbg.usedFraction === 'number' ? dbg.usedFraction : null,
    usedTokens: dbg && typeof dbg.usedTokens === 'number' ? dbg.usedTokens : null,
    attached: !!(dbg && dbg.attached),
    /* The vial canvas mounts only when the context card is OPEN
     * (upstream pt() returns early while the card is hidden); the
     * user opens it by tapping a bar chip. */
    cardOpen: !!(dbg && dbg.cardOpen),
    mode: dbg && dbg.mode ? dbg.mode : null,
    motionTier: dbg && dbg.motionTier ? dbg.motionTier : null,
    telemetry: !!window.__agPrismTelemetry,
    vialCore: !!window.__agVialCore,
    capsuleSkin: !!window.__agPrismCapsuleSkin,
    bridge: !!window.__agCsPulseVialBridge,
    bridgeInst: !!window.__agCsPulseBridgeInst,
    fallbackHost: !!(window.agPulseHost && window.agPulseHost.__prismFallback)
  };
}

/**
 * patches/prism-vial/public-api.js - expose probe and start immediately.
 *
 * The vial reads the live model through the same host bridge the picker
 * uses, and the live config through __agPrism.getState().cfg (slice A).
 * setEnabled() is the only writer: persist the ag_prism_vial flag
 * (+ mirror into __agPrism config) -> sync. destroy() tears down per
 * REMOVE_EXPRESSION (bridge destroy -> telemetry destroy -> remove
 * owned DOM/CSS) and leaves the namespace so install() can run again.
 * The vendored module globals (__agVialCore, __agPrismCapsuleSkin,
 * __agCsPulseVialBridge, __agPrismTelemetry) stay loaded across a
 * destroy, like the picker's module globals — only the mounted
 * instance, bar host and vial canvas go.
 */
window.__agPrismVial = {
  __installed: true,
  version: PRISM_VIAL_VERSION,
  isEnabled: isPrismVialEnabled,
  setEnabled: setPrismVialEnabled,
  sync: syncPrismVial,
  install: installPrismVial,
  destroy: destroyPrismVial,
  probe: probePrismVial,
  getDebugState: getPrismVialDebug,
  getSnapshot: getPrismVialSnapshot,
  getDataSource: probePrismVialDataSource
};

installPrismVial();


})();
