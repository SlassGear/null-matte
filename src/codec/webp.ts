import createModule from "./vendor/webp.generated.mjs";
import wasmUrl from "./vendor/webp.generated.wasm?url";
import { assertSize, MAX_FRAMES } from "../engine/raster";
import type { Raster } from "../engine/types";

interface WebpModule {
  HEAPU8: Uint8Array;
  _malloc(n: number): number;
  _free(p: number): void;
  _seq_dec_open(p: number, n: number): number;
  _seq_dec_width(d: number): number;
  _seq_dec_height(d: number): number;
  _seq_dec_count(d: number): number;
  _seq_dec_loop(d: number): number;
  _seq_dec_time(d: number): number;
  _seq_dec_next(d: number): number;
  _seq_dec_close(d: number): void;
  _seq_enc_open(w: number, h: number, loop: number): number;
  _seq_enc_push(e: number, p: number, ms: number): number;
  _seq_enc_finish(e: number, ms: number): number;
  _seq_enc_size(e: number): number;
  _seq_enc_bytes(e: number): number;
  _seq_enc_close(e: number): void;
}

let loading: Promise<WebpModule> | undefined;
function codec() {
  loading ??= (createModule({ locateFile: () => wasmUrl }) as Promise<WebpModule>).catch(error => {
    loading = undefined;
    throw error;
  });
  return loading;
}

export async function openWebp(bytes: Uint8Array) {
  const m = await codec();
  const input = m._malloc(bytes.length);
  if (!input) throw new Error("无法为 WebP 分配内存。");
  m.HEAPU8.set(bytes, input);
  const state = m._seq_dec_open(input, bytes.length);
  if (!state) {
    m._free(input);
    throw new Error("WebP 文件损坏、格式不受支持或画布过大。");
  }
  const width = m._seq_dec_width(state), height = m._seq_dec_height(state);
  const count = m._seq_dec_count(state);
  const loop = m._seq_dec_loop(state) === 0;
  let stamp = 0, closed = false;
  function close() {
    if (closed) return;
    closed = true;
    m._seq_dec_close(state);
    m._free(input);
  }
  try {
    assertSize(width, height);
    if (count < 1 || count > MAX_FRAMES) throw new Error(`WebP 帧数应在 1–${MAX_FRAMES} 之间。`);
  } catch (error) {
    close();
    throw error;
  }
  return {
    width, height, count, loop, close,
    next(): Raster & { durationMs: number; zeroDuration: boolean } {
      if (closed) throw new Error("WebP 解码器已关闭。");
      const ptr = m._seq_dec_next(state);
      if (!ptr) throw new Error("无法解码 WebP 动画帧。");
      const data = new Uint8ClampedArray(width * height * 4);
      data.set(m.HEAPU8.subarray(ptr, ptr + data.length));
      const end = m._seq_dec_time(state);
      const zeroDuration = count > 1 && end <= stamp;
      const durationMs = count === 1 ? 42 : Math.max(1, end - stamp);
      stamp = end;
      return { width, height, data, durationMs, zeroDuration };
    },
  };
}

export async function createWebpEncoder(width: number, height: number, loop: boolean) {
  assertSize(width, height);
  const m = await codec();
  const state = m._seq_enc_open(width, height, Number(loop));
  if (!state) throw new Error("无法初始化 WebP 编码器。");
  const buf = m._malloc(width * height * 4);
  if (!buf) { m._seq_enc_close(state); throw new Error("无法为 WebP 帧分配内存。"); }
  let closed = false, stamp = 0;
  return {
    push(frame: Raster, durationMs: number) {
      if (closed || frame.width !== width || frame.height !== height) throw new Error("WebP 帧画布不一致。");
      m.HEAPU8.set(frame.data, buf);
      if (!m._seq_enc_push(state, buf, stamp)) throw new Error("WebP 编码失败。");
      stamp += durationMs;
    },
    finish() {
      if (closed || !m._seq_enc_finish(state, stamp)) throw new Error("无法写出无损 WebP。");
      const p = m._seq_enc_bytes(state), size = m._seq_enc_size(state);
      if (!p || size < 1) throw new Error("WebP 编码结果为空。");
      const bytes = new Uint8Array(size);
      bytes.set(m.HEAPU8.subarray(p, p + size));
      return new Blob([bytes], { type: "image/webp" });
    },
    close() {
      if (closed) return;
      closed = true;
      m._seq_enc_close(state);
      m._free(buf);
    },
  };
}
