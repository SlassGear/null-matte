import { keyFrame } from "./key.js";
import { importMedia, pngBytes, rasterFromBlob } from "./media";
import { scaleRaster } from "./raster";
import { sequenceWriter } from "./sequence";
import type { Frame, Raster } from "./types";
import type { ExportRequest, Job, WorkerResponse } from "./worker-protocol";

const cache = new Map<string, Raster>();
let used = 0;
const cacheBudget = 48 * 1024 * 1024;
const send = (message: WorkerResponse, transfer?: Transferable[]) => self.postMessage(message, { transfer });

async function getRaster(frame: Frame, reusable: boolean) {
  if (reusable) {
    const saved = cache.get(frame.hash);
    if (saved) {
      cache.delete(frame.hash);
      cache.set(frame.hash, saved);
      return saved;
    }
  }
  const raster = await rasterFromBlob(frame.blob);
  if (reusable && raster.data.byteLength <= cacheBudget) {
    while (used + raster.data.byteLength > cacheBudget) {
      const first = cache.keys().next().value!;
      used -= cache.get(first)!.data.byteLength;
      cache.delete(first);
    }
    used += raster.data.byteLength;
    cache.set(frame.hash, raster);
  }
  return raster;
}

async function exportClip(job: ExportRequest, progress: (done: number, total: number, stage?: string) => void) {
  const w = job.scale?.width ?? job.clip.width;
  const h = job.scale?.height ?? job.clip.height;
  const indices = job.format === "png" ? [job.frame] : job.clip.frames.map((_, i) => i);
  const writer = job.format === "zip" ? sequenceWriter([w, h], job.loop) : null;
  if (job.format === "webp") progress(0, indices.length, "初始化 WebP 编解码器…");
  const encoder = job.format === "webp"
    ? await (await import("../codec/webp")).createWebpEncoder(w, h, job.loop)
    : null;
  const stage = job.format === "webp" ? "编码无损 WebP" : job.format === "zip" ? "打包透明序列 ZIP" : "导出透明 PNG";
  try {
    for (const [done, index] of indices.entries()) {
      const frame = job.clip.frames[index];
      const raster = await getRaster(frame, false);
      const settings = job.recipe.overrides[index] ?? job.recipe.shared;
      const keyed = { ...raster, data: keyFrame(raster, settings).data };
      const output = job.scale ? scaleRaster(keyed, job.scale) : keyed;
      progress(done + 1, indices.length, stage);
      if (job.format === "png") return new Blob([new Uint8Array(pngBytes(output))], { type: "image/png" });
      if (writer) writer.push(pngBytes(output), frame.durationMs);
      if (encoder) encoder.push(output, frame.durationMs);
    }
    return writer ? writer.finish() : encoder!.finish();
  } finally {
    encoder?.close();
  }
}

self.onmessage = async ({ data }: MessageEvent<{ id: number; job: Job }>) => {
  const { id, job } = data;
  const progress = (done: number, total: number, stage?: string) => send({ id, event: "progress", done, total, stage });
  try {
    if (job.kind === "preview") {
      const decoded = await getRaster(job.frame, !job.transient);
      // Buffered frames already belong to the player and should not also be held in the worker cache.
      const raw = job.transient ? decoded : { ...decoded, data: decoded.data.slice() };
      if (!job.settings) {
        send({ id, event: "done", value: { raw } }, [raw.data.buffer]);
        return;
      }
      const result = keyFrame(decoded, job.settings);
      const keyed = { width: raw.width, height: raw.height, data: result.data };
      const resized = job.scale ? scaleRaster(keyed, job.scale) : undefined;
      const { transparent, partial, pixels } = result;
      const transfer: Transferable[] = [raw.data.buffer, keyed.data.buffer];
      if (resized) transfer.push(resized.data.buffer);
      send({ id, event: "done", value: { raw, keyed, resized, transparent, partial, pixels } }, transfer);
    } else if (job.kind === "import") {
      send({ id, event: "done", value: await importMedia(job.files, job.fps, progress, job.options) });
    } else {
      send({ id, event: "done", value: await exportClip(job, progress) });
    }
  } catch (error) {
    send({ id, event: "error", message: error instanceof Error ? error.message : String(error) });
  }
};
