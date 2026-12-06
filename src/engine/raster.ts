import type { Raster, Scale } from "./types";

export const MAX_PIXELS = 16_777_216;
export const MAX_FRAMES = 600;

export function assertSize(width: number, height: number) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
      width > 8192 || height > 8192 || width * height > MAX_PIXELS) {
    throw new Error("画布尺寸无效或超出 8192 px 单边／1600 万像素的处理范围。");
  }
}

function footprint(index: number, source: number, target: number) {
  const lo = index * source / target, hi = (index + 1) * source / target;
  return { lo, hi, start: Math.floor(lo), end: Math.min(source, Math.ceil(hi)) };
}

export function scaleRaster(input: Raster, options: Scale): Raster {
  const { width, height, filter, hardAlpha } = options;
  assertSize(width, height);
  const fit = Math.min(width / input.width, height / input.height);
  const w = Math.max(1, Math.min(width, Math.round(input.width * fit)));
  const h = Math.max(1, Math.min(height, Math.round(input.height * fit)));
  const left = Math.floor((width - w) / 2), top = Math.floor((height - h) / 2);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < h; y++) {
    const yy = footprint(y, input.height, h);
    for (let x = 0; x < w; x++) {
      const out = ((top + y) * width + left + x) * 4;
      if (filter === "nearest") {
        const sy = Math.min(input.height - 1, Math.floor((y + 0.5) * input.height / h));
        const sx = Math.min(input.width - 1, Math.floor((x + 0.5) * input.width / w));
        const from = (sy * input.width + sx) * 4;
        const a = input.data[from + 3];
        if (!a || (hardAlpha && a < 128)) continue;
        data[out] = input.data[from];
        data[out + 1] = input.data[from + 1];
        data[out + 2] = input.data[from + 2];
        data[out + 3] = hardAlpha ? 255 : a;
        continue;
      }
      const xx = footprint(x, input.width, w);
      let a = 0, r = 0, g = 0, b = 0;
      for (let sy = yy.start; sy < yy.end; sy++) {
        const wy = Math.min(sy + 1, yy.hi) - Math.max(sy, yy.lo);
        for (let sx = xx.start; sx < xx.end; sx++) {
          const wx = Math.min(sx + 1, xx.hi) - Math.max(sx, xx.lo);
          const from = (sy * input.width + sx) * 4;
          const wa = wx * wy * input.data[from + 3];
          a += wa;
          r += wa * input.data[from];
          g += wa * input.data[from + 1];
          b += wa * input.data[from + 2];
        }
      }
      // Area-average premultiplied color, then return straight RGBA.
      const alpha = Math.round(a / ((xx.hi - xx.lo) * (yy.hi - yy.lo)));
      if (!a || !alpha || (hardAlpha && alpha < 128)) continue;
      data[out] = r / a;
      data[out + 1] = g / a;
      data[out + 2] = b / a;
      data[out + 3] = hardAlpha ? 255 : alpha;
    }
  }
  return { width, height, data };
}
