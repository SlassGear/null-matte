import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { decode, encode } from "fast-png";
import { asHex, estimateBorder } from "./key.js";
import { assertSize, MAX_FRAMES } from "./raster";
import type { ImportOptions } from "./import-plan";
import { naturalOrder, openSequence } from "./sequence";
import { uniformDurations } from "./timeline";
import type { Clip, Frame, Raster } from "./types";

const sourceBudget = 512 * 1024 * 1024;
export type Progress = (done: number, total: number, stage?: string) => void;

export function hashBytes(bytes: Uint8Array) {
  return bytesToHex(sha256(bytes));
}

export function pngBytes(raster: Raster) {
  return encode({
    width: raster.width,
    height: raster.height,
    channels: 4,
    depth: 8,
    data: new Uint8Array(raster.data.buffer, raster.data.byteOffset, raster.data.length),
  });
}

type Format = "png" | "jpeg" | "webp" | "gif";
function sniff(bytes: Uint8Array): Format {
  if (bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) {
    if (bytes.length < 24) throw new Error("PNG 头不完整。");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    assertSize(view.getUint32(16), view.getUint32(20));
    for (let p = 8; p + 12 <= bytes.length;) {
      const kind = String.fromCharCode(...bytes.subarray(p + 4, p + 8));
      if (kind === "acTL") throw new Error("动画 PNG 请先转成动画 WebP、GIF 或 PNG 序列。");
      if (kind === "IDAT") break;
      p += 12 + view.getUint32(p);
    }
    return "png";
  }
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "jpeg";
  if (String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP") return "webp";
  if (/^GIF8[79]a$/.test(String.fromCharCode(...bytes.subarray(0, 6)))) return "gif";
  throw new Error("文件不是支持的 PNG、JPEG、WebP 或 GIF 图像。");
}

async function fromCanvas(blob: Blob): Promise<Raster> {
  const bitmap = await createImageBitmap(blob);
  try {
    assertSize(bitmap.width, bitmap.height);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("当前浏览器无法解码图像画布。");
    context.drawImage(bitmap, 0, 0);
    return { width: bitmap.width, height: bitmap.height,
      data: new Uint8ClampedArray(context.getImageData(0, 0, bitmap.width, bitmap.height).data) };
  } finally {
    bitmap.close();
  }
}

async function readStill(bytes: Uint8Array<ArrayBuffer>, blob: Blob, type = sniff(bytes)): Promise<Raster> {
  if (type === "png") {
    // Keep 8-bit straight alpha exact. Use the browser for indexed or 16-bit PNGs.
    const result = decode(bytes, { checkCrc: true });
    if (result.depth === 8 && !result.palette && !result.transparency && !result.iccEmbeddedProfile) {
      const { width, height, channels, data } = result;
      const rgba = new Uint8ClampedArray(width * height * 4);
      for (let i = 0, j = 0; i < rgba.length; i += 4, j += channels) {
        rgba[i] = data[j];
        rgba[i + 1] = channels >= 3 ? data[j + 1] : data[j];
        rgba[i + 2] = channels >= 3 ? data[j + 2] : data[j];
        rgba[i + 3] = channels === 4 ? data[j + 3] : channels === 2 ? data[j + 1] : 255;
      }
      return { width, height, data: rgba };
    }
  }
  const decoder = await openAnimation(type, bytes);
  if (decoder) {
    try {
      if (decoder.count !== 1) throw new Error(`动画 ${type === "gif" ? "GIF" : "WebP"} 请作为单个文件导入。`);
      return decoder.next();
    } finally {
      decoder.close();
    }
  }
  return fromCanvas(blob);
}

interface Animation {
  width: number;
  height: number;
  count: number;
  loop: boolean;
  next(): Raster & { durationMs: number; zeroDuration?: boolean; shortDelay?: boolean };
  close(): void;
}

/** WebP and GIF share one import path; other formats have no frames to walk. */
async function openAnimation(type: Format, bytes: Uint8Array): Promise<Animation | null> {
  if (type === "webp") return (await import("../codec/webp")).openWebp(bytes);
  if (type === "gif") return { ...(await import("../codec/gif")).openGif(bytes), close() {} };
  return null;
}

export async function rasterFromBlob(blob: Blob): Promise<Raster> {
  return readStill(new Uint8Array(await blob.arrayBuffer()), blob);
}

export function suggestedScreen(raster: Raster): string | null {
  const color = estimateBorder(raster);
  if (!color) return null;
  const key = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  const high = Math.max(...key), low = Math.min(...key);
  if (high < 60 || (high - low) / high < 0.35) return null;
  let close = 0, count = 0;
  const check = (x: number, y: number) => {
    const i = (y * raster.width + x) * 4;
    count++;
    if (raster.data[i + 3] > 245 &&
        key.reduce((r, c, j) => r + (raster.data[i + j] - c) ** 2, 0) <= 1024) close++;
  };
  for (let x = 0; x < raster.width; x += Math.max(1, Math.floor(raster.width / 120))) {
    check(x, 0);
    check(x, raster.height - 1);
  }
  for (let y = 0; y < raster.height; y += Math.max(1, Math.floor(raster.height / 120))) {
    check(0, y);
    check(raster.width - 1, y);
  }
  return close / count >= 0.85 ? asHex(key) : null;
}

function clipId(frames: Frame[]) {
  return "local-" + hashBytes(new TextEncoder().encode(frames.map(f => f.hash + "/" + f.durationMs).join(","))).slice(0, 24);
}

/** `options.durationMs` keeps the caller's frame order and timing (from a sidecar such as source.json). */
export async function importMedia(files: File[], fps: number, progress: Progress, options: ImportOptions = {}): Promise<Clip> {
  if (!files.length || files.length > MAX_FRAMES) throw new Error(`请选择 1–${MAX_FRAMES} 帧。`);
  if (files.reduce((sum, f) => sum + f.size, 0) > sourceBudget) throw new Error("本次导入超过 512 MiB。");
  let loop = options.loop ?? true;
  let declared: [number, number] | undefined;
  const first = files[0];
  const label = options.name ?? (files.length === 1 ? first.name : `导入序列 · ${files.length} 帧`);
  if (files.length === 1 && !/\.zip$/i.test(first.name)) {
    const bytes = new Uint8Array(await first.arrayBuffer());
    const format = sniff(bytes);
    if (format === "webp") progress(0, 0, "初始化 WebP 编解码器…");
    const decoder = await openAnimation(format, bytes);
    if (decoder) {
      const frames: Frame[] = [];
      let screen: string | null = null, used = 0, hadZeroDuration = false, shortDelays = 0;
      try {
        for (let i = 0; i < decoder.count; i++) {
          const raster = decoder.next();
          hadZeroDuration ||= !!raster.zeroDuration;
          if (raster.shortDelay) shortDelays++;
          const data = decoder.count === 1 ? bytes : new Uint8Array(pngBytes(raster));
          used += data.length;
          if (used > sourceBudget) throw new Error("动画展开后的素材超过 512 MiB，请先分段。");
          if (i === 0) screen = suggestedScreen(raster);
          const blob = decoder.count === 1 ? first : new Blob([data], { type: "image/png" });
          frames.push({ name: decoder.count === 1 ? first.name : `帧 ${i + 1}`, hash: hashBytes(data),
            blob, durationMs: decoder.count === 1 ? uniformDurations(1, fps)[0] : raster.durationMs });
          progress(i + 1, decoder.count, format === "webp" ? "解码 WebP 序列帧" : "解码 GIF 动画");
        }
        return { id: clipId(frames), name: label, width: decoder.width, height: decoder.height,
          frames, screen, loop: decoder.count === 1 ? loop : decoder.loop, hadZeroDuration,
          ...(shortDelays ? { shortDelays } : {}) };
      } finally {
        decoder.close();
      }
    }
  }
  let inputs: { name: string; blob: Blob; durationMs: number }[];
  const zip = files.find(f => /\.zip$/i.test(f.name));
  if (zip) {
    if (files.length !== 1) throw new Error("序列 ZIP 请单独与配方一起导入，不与其他图片混选。");
    progress(0, 0, "解包序列 ZIP…");
    const sequence = openSequence(new Uint8Array(await zip.arrayBuffer()), fps);
    inputs = sequence.items;
    loop = sequence.loop;
    declared = sequence.size;
  } else {
    const given = options.durationMs?.length === files.length ? options.durationMs : undefined;
    const order = given ? files : [...files].sort((a, b) => naturalOrder.compare(a.name, b.name));
    const times = given ?? uniformDurations(order.length, fps);
    inputs = order.map((blob, i) => ({ name: blob.name, blob, durationMs: times[i] }));
  }
  let width = declared?.[0] ?? 0, height = declared?.[1] ?? 0;
  let screen: string | null = null;
  const frames: Frame[] = [];
  for (const input of inputs) {
    const bytes = new Uint8Array(await input.blob.arrayBuffer());
    let raster: Raster;
    try { raster = await readStill(bytes, input.blob); }
    catch (error) { throw new Error(`${input.name}：${error instanceof Error ? error.message : "无法解码。"}`, { cause: error }); }
    if (width === 0) { width = raster.width; height = raster.height; }
    if (raster.width !== width || raster.height !== height) {
      throw new Error(`${input.name} 的画布为 ${raster.width}×${raster.height}，应为 ${width}×${height}。素材未替换。`);
    }
    if (!frames.length) screen = suggestedScreen(raster);
    frames.push({ ...input, hash: hashBytes(bytes) });
    progress(frames.length, inputs.length);
  }
  return { id: clipId(frames), name: label, width, height, frames, screen, loop };
}
