import { GifReader } from "omggif";
import { assertSize, MAX_FRAMES } from "../engine/raster";
import type { Raster } from "../engine/types";

/** Browsers play GIF delays of 0–10 ms as 100 ms; follow them so timing matches what users saw. */
const shortDelayMs = 100;

export function isGif(bytes: Uint8Array) {
  return bytes.length >= 6 && String.fromCharCode(...bytes.subarray(0, 6)).match(/^GIF8[79]a$/) !== null;
}

/**
 * Full-canvas RGBA frames of a GIF, composited the way browsers show them: transparent start
 * (the background colour is ignored), frame pixels drawn over the canvas, then each frame's
 * disposal applied before the next one (2 clears its rectangle, 3 restores the previous canvas).
 */
export function openGif(bytes: Uint8Array) {
  let reader: GifReader;
  try { reader = new GifReader(bytes); }
  catch (error) { throw new Error(`GIF 文件损坏或格式不受支持：${error instanceof Error ? error.message : ""}`, { cause: error }); }
  const { width, height } = reader;
  assertSize(width, height);
  const count = reader.numFrames();
  if (count < 1 || count > MAX_FRAMES) throw new Error(`GIF 帧数应在 1–${MAX_FRAMES} 之间。`);
  // omggif returns null when there is no NETSCAPE block: such GIFs play once.
  const loopCount = reader.loopCount() as number | null;
  const canvas = new Uint8ClampedArray(width * height * 4);
  let index = 0, pending: (() => void) | undefined;
  return {
    width, height, count,
    loop: loopCount === 0,
    next(): Raster & { durationMs: number; shortDelay: boolean } {
      if (index >= count) throw new Error("GIF 没有更多帧。");
      pending?.();
      const info = reader.frameInfo(index);
      if (info.x + info.width > width || info.y + info.height > height) {
        throw new Error(`GIF 第 ${index + 1} 帧超出画布。`);
      }
      const saved = info.disposal === 3 ? canvas.slice() : undefined;
      try { reader.decodeAndBlitFrameRGBA(index, canvas); }
      catch (error) { throw new Error(`无法解码 GIF 第 ${index + 1} 帧。`, { cause: error }); }
      const frame = canvas.slice();
      pending = info.disposal === 2 ? () => {
        for (let y = info.y; y < info.y + info.height; y++) canvas.fill(0, (y * width + info.x) * 4, (y * width + info.x + info.width) * 4);
      } : saved ? () => canvas.set(saved) : undefined;
      index++;
      const shortDelay = count > 1 && info.delay <= 1;
      const durationMs = count === 1 ? 42 : shortDelay ? shortDelayMs : info.delay * 10;
      return { width, height, data: frame, durationMs, shortDelay };
    },
  };
}
