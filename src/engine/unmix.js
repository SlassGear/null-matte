// Keying that keeps semi-transparency: colour difference plus unmixing of a known screen.
//
// Every pixel is modelled as C = a*F + (1-a)*B, B being the screen colour at that pixel.
// 1. B: a smooth per-pixel screen estimate, so uneven or gradient screens key evenly.
// 2. a: how far the screen channels rise above the others, relative to the screen itself.
// 3. F: the screen unmixed out of C, then pulled towards nearby opaque colours so white hair
//    does not turn cyan, and leftover screen colour in see-through pixels turned grey.
import { clip } from './planes.js';

const SURE_PURITY = .85, SURE_LEVEL = .25, TRUST = .05;
const OPAQUE = .98, PRIOR_DISTANCE = 10, PRIOR_RESIDUAL = .08;

/** Which channels make up the screen: green -> G, blue -> B, magenta -> R+B, yellow -> R+G. */
export function screenChannels(key) {
  const max = Math.max(...key), min = Math.min(...key), mid = (max + min) / 2;
  const screen = key.map(v => v > mid);
  if (!screen.some(Boolean)) screen[key.indexOf(max)] = true;
  return screen;
}

/**
 * Box mean along rows then columns. Near the frame edge the window shrinks to stay centred on
 * the pixel, so a linear gradient averages to its own value there instead of being pulled
 * towards the inside (a darker top band would otherwise keep a haze).
 */
function centredMean(plane, w, h, r) {
  const out = new Float32Array(plane.length), tmp = new Float32Array(plane.length);
  const pass = (src, dst, n, count, stride, step) => {
    const sums = new Float64Array(n + 1);
    for (let line = 0; line < count; line++) {
      const base = line * stride;
      for (let k = 0; k < n; k++) sums[k + 1] = sums[k] + src[base + k * step];
      for (let k = 0; k < n; k++) {
        const reach = Math.min(r, k, n - 1 - k);
        dst[base + k * step] = (sums[k + reach + 1] - sums[k - reach]) / (2 * reach + 1);
      }
    }
  };
  pass(plane, tmp, w, h, w, 1);
  pass(tmp, out, h, w, 1, w);
  return out;
}

/**
 * Screen colour per pixel: a normalised blur of confidently-screen pixels (three box passes
 * approximate a Gaussian of this radius), falling back to the key where no screen is near.
 */
function screenMap(c, sure, key, w, h, radius) {
  const size = w * h, bg = new Float32Array(size * 3);
  let any = false;
  for (let i = 0; i < size; i++) if (sure[i]) { any = true; break; }
  if (radius <= 0 || !any) {
    for (let i = 0; i < size; i++) bg.set(key, i * 3);
    return bg;
  }
  const blur = plane => centredMean(centredMean(centredMean(plane, w, h, radius), w, h, radius), w, h, radius);
  const den = blur(sure);
  const num = [0, 1, 2].map(ch => {
    const plane = new Float32Array(size);
    for (let i = 0; i < size; i++) plane[i] = c[i * 3 + ch] * sure[i];
    return blur(plane);
  });
  for (let i = 0; i < size; i++) {
    const trust = clip(den[i] / TRUST), d = Math.max(den[i], 1e-6);
    for (let ch = 0; ch < 3; ch++) bg[i * 3 + ch] = trust * (num[ch][i] / d) + (1 - trust) * key[ch];
  }
  return bg;
}

/** Spreads opaque colours outwards (pyramid push-pull), with each pixel's distance to them. */
function fillOpaque(fg, alpha, w, h) {
  const size = w * h;
  let weight = new Float32Array(size), num = new Float32Array(size * 3);
  for (let i = 0; i < size; i++) if (alpha[i] >= OPAQUE) {
    weight[i] = 1;
    for (let ch = 0; ch < 3; ch++) num[i * 3 + ch] = fg[i * 3 + ch];
  }
  const dist = chamfer(weight, w, h);
  const stack = [];
  let lw = w, lh = h;
  for (let level = 0; level < 8; level++) {
    stack.push({ num, weight, w: lw, h: lh });
    if (Math.min(lw, lh) < 4) break;
    const nw = Math.ceil(lw / 2), nh = Math.ceil(lh / 2);
    const nextNum = new Float32Array(nw * nh * 3), nextWeight = new Float32Array(nw * nh);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      let count = 0;
      const o = y * nw + x;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const sx = 2 * x + dx, sy = 2 * y + dy;
        if (sx >= lw || sy >= lh) continue;
        const s = sy * lw + sx;
        count++;
        nextWeight[o] += weight[s];
        for (let ch = 0; ch < 3; ch++) nextNum[o * 3 + ch] += num[s * 3 + ch];
      }
      nextWeight[o] /= count;
      for (let ch = 0; ch < 3; ch++) nextNum[o * 3 + ch] /= count;
    }
    num = nextNum; weight = nextWeight; lw = nw; lh = nh;
  }
  let top = stack[stack.length - 1];
  let est = new Float32Array(top.w * top.h * 3);
  for (let i = 0; i < top.w * top.h; i++) {
    const d = Math.max(top.weight[i], 1e-6);
    for (let ch = 0; ch < 3; ch++) est[i * 3 + ch] = top.num[i * 3 + ch] / d;
  }
  for (let level = stack.length - 2; level >= 0; level--) {
    const fine = stack[level], next = new Float32Array(fine.w * fine.h * 3);
    for (let y = 0; y < fine.h; y++) {
      const cy = clip((y + .5) * top.h / fine.h - .5, 0, top.h - 1), y0 = Math.floor(cy);
      const y1 = Math.min(top.h - 1, y0 + 1), fy = cy - y0;
      for (let x = 0; x < fine.w; x++) {
        const cx = clip((x + .5) * top.w / fine.w - .5, 0, top.w - 1), x0 = Math.floor(cx);
        const x1 = Math.min(top.w - 1, x0 + 1), fx = cx - x0;
        const i = y * fine.w + x, t = clip(fine.weight[i] / .5), d = Math.max(fine.weight[i], 1e-6);
        for (let ch = 0; ch < 3; ch++) {
          const up = (est[(y0 * top.w + x0) * 3 + ch] * (1 - fx) + est[(y0 * top.w + x1) * 3 + ch] * fx) * (1 - fy) +
            (est[(y1 * top.w + x0) * 3 + ch] * (1 - fx) + est[(y1 * top.w + x1) * 3 + ch] * fx) * fy;
          next[i * 3 + ch] = t * (fine.num[i * 3 + ch] / d) + (1 - t) * up;
        }
      }
    }
    est = next; top = fine;
  }
  return { local: est, dist };
}

/** Two-pass chamfer distance (1, √2) from every pixel to the nearest pixel set in `inside`. */
function chamfer(inside, w, h) {
  const d = new Float32Array(w * h).fill(Infinity), diag = Math.SQRT2;
  for (let i = 0; i < w * h; i++) if (inside[i]) d[i] = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + 1);
    if (y > 0) {
      v = Math.min(v, d[i - w] + 1);
      if (x > 0) v = Math.min(v, d[i - w - 1] + diag);
      if (x < w - 1) v = Math.min(v, d[i - w + 1] + diag);
    }
    d[i] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    let v = d[i];
    if (x < w - 1) v = Math.min(v, d[i + 1] + 1);
    if (y < h - 1) {
      v = Math.min(v, d[i + w] + 1);
      if (x < w - 1) v = Math.min(v, d[i + w + 1] + diag);
      if (x > 0) v = Math.min(v, d[i + w - 1] + diag);
    }
    d[i] = v;
  }
  return d;
}

/**
 * Coverage and straight foreground colour, both 0..1. `alpha` already includes the source
 * alpha; `local` is the nearby opaque colour, used for pixels that later grow into view.
 */
export function unmixPlanes(image, p, keyRgb) {
  const { width: w, height: h, data } = image;
  const size = w * h;
  const key = keyRgb.map(v => v / 255);
  const screen = screenChannels(key);
  const S = [0, 1, 2].filter(ch => screen[ch]), O = [0, 1, 2].filter(ch => !screen[ch]);
  const low = (x, o, list) => { let v = Infinity; for (const ch of list) v = Math.min(v, x[o + ch]); return v; };
  const high = (x, o, list) => { let v = -Infinity; for (const ch of list) v = Math.max(v, x[o + ch]); return v; };
  // Screen channels above every other channel. Measured against the max, not the mean, so
  // yellow, gold and cyan (green never above both red and blue) stay opaque on a green screen.
  const excess = (x, o) => low(x, o, S) - high(x, o, O);

  const c = new Float32Array(size * 3), sure = new Float32Array(size);
  const sureFrom = SURE_PURITY * Math.max(excess(key, 0), 1e-3) / Math.max(low(key, 0, S), 1e-3);
  for (let i = 0, j = 0; i < size; i++, j += 4) {
    for (let ch = 0; ch < 3; ch++) c[i * 3 + ch] = data[j + ch] / 255;
    // As pure as the screen itself at any brightness, so a darker band of an uneven screen
    // still counts.
    const level = low(c, i * 3, S);
    if (data[j + 3] === 255 && level > SURE_LEVEL && excess(c, i * 3) / level > sureFrom) sure[i] = 1;
  }
  const bg = screenMap(c, sure, key, w, h, Math.round(p.screenRadius));

  // Colour is solved with the physical coverage; 背景容差 and 实心阈值 only snap the output
  // alpha at the end, so they do not push screen colour into (or out of) the foreground.
  const alpha = new Float32Array(size), fg = new Float32Array(size * 3);
  for (let i = 0; i < size; i++) {
    const o = i * 3;
    const a = 1 - clip(excess(c, o) / Math.max(excess(bg, o), 1e-3));
    alpha[i] = a;
    for (let ch = 0; ch < 3; ch++) {
      const premult = clip(c[o + ch] - (1 - a) * bg[o + ch], 0, a);
      fg[o + ch] = premult / Math.max(a, 1e-6);
    }
  }

  // Partial pixels near opaque ones: re-solve along screen -> local opaque colour, which keeps
  // the hue of hair and edges instead of the colour-difference default.
  const { local, dist } = fillOpaque(fg, alpha, w, h);
  for (let i = 0; i < size; i++) {
    const a = alpha[i];
    if (a <= 0 || a >= OPAQUE || dist[i] > PRIOR_DISTANCE) continue;
    const o = i * 3;
    let dot = 0, norm = 0;
    for (let ch = 0; ch < 3; ch++) {
      const d = local[o + ch] - bg[o + ch];
      dot += (c[o + ch] - bg[o + ch]) * d; norm += d * d;
    }
    const t = clip(dot / Math.max(norm, 1e-6));
    if (t <= 0) continue;
    let residual = 0;
    for (let ch = 0; ch < 3; ch++) residual += (bg[o + ch] + t * (local[o + ch] - bg[o + ch]) - c[o + ch]) ** 2;
    if (Math.sqrt(residual) >= PRIOR_RESIDUAL) continue;
    const weight = clip(1 - dist[i] / PRIOR_DISTANCE);
    for (let ch = 0; ch < 3; ch++) fg[o + ch] = weight * local[o + ch] + (1 - weight) * fg[o + ch];
    alpha[i] = (1 - weight) * a + weight * t;
  }

  // 溢色平衡: in see-through pixels the leftover screen colour is limited towards the mean of
  // the other channels and moved to grey. Opaque pixels are untouched, so yellow keeps its green.
  const strength = p.balance / 100;
  const lo = p.tolerance / 100, hi = 1 - p.solid / 100, span = Math.max(hi - lo, 1e-6);
  for (let i = 0, j = 3; i < size; i++, j += 4) {
    const o = i * 3, a = alpha[i];
    if (strength > 0 && a < 1) {
      const limitMix = 1 - clip((1 - a) * 2);
      let mean = 0;
      for (const ch of O) mean += fg[o + ch];
      mean /= O.length;
      const limit = limitMix * high(fg, o, O) + (1 - limitMix) * mean;
      const spill = Math.max(0, low(fg, o, S) - limit) * strength;
      if (spill > 0) {
        for (const ch of S) fg[o + ch] -= spill;
        for (const ch of O) fg[o + ch] += spill * S.length / 3;
      }
    }
    const snapped = clip((a - lo) / span);
    for (let ch = 0; ch < 3; ch++) fg[o + ch] = snapped > 0 ? clip(fg[o + ch]) : 0;
    alpha[i] = snapped * data[j] / 255;
  }
  return { alpha, fg, local };
}
