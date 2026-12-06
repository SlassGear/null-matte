import { strFromU8, strToU8, unzipSync, Zip, ZipPassThrough } from "fflate";
import { MAX_FRAMES, assertSize } from "./raster";
import { uniformDurations } from "./timeline";
import type { SequenceManifest } from "./types";

const archiveBudget = 512 * 1024 * 1024;
export const naturalOrder = new Intl.Collator("zh-CN", { numeric: true, sensitivity: "base" });
const validPath = (name: string) => !name.startsWith("/") && !name.includes("\\") &&
  !name.includes(":") && !name.split("/").includes("..");

export function openSequence(bytes: Uint8Array, fps: number) {
  let total = 0, count = 0;
  let files;
  try {
    files = unzipSync(bytes, { filter(entry) {
      if (!validPath(entry.name)) throw new Error("ZIP 中存在无效路径。");
      if (entry.name !== "animation.json" && !/\.png$/i.test(entry.name)) return false;
      total += entry.originalSize;
      count += Number(entry.name !== "animation.json");
      if (total > archiveBudget || count > MAX_FRAMES) throw new Error("ZIP 的帧数或解压大小超出处理范围。");
      return true;
    } });
  } catch (error) {
    throw new Error(`无法读取序列 ZIP：${error instanceof Error ? error.message : "文件损坏。"}`, { cause: error });
  }
  const metadata = files["animation.json"];
  if (metadata) {
    let manifest: SequenceManifest;
    try { manifest = JSON.parse(strFromU8(metadata)) as SequenceManifest; }
    catch { throw new Error("ZIP 中的 animation.json 无法读取。"); }
    if (manifest?.version !== 1 || !Array.isArray(manifest.size) || manifest.size.length !== 2 ||
        !Array.isArray(manifest.frames) || !manifest.frames.length || manifest.frames.length > MAX_FRAMES) {
      throw new Error("ZIP 中的动画清单格式不受支持。");
    }
    assertSize(...manifest.size);
    const declared = new Set<string>();
    const items = manifest.frames.map(f => {
      if (typeof f?.path !== "string" || !validPath(f.path) || !/\.png$/i.test(f.path) ||
          !files[f.path] || declared.has(f.path) || !Number.isInteger(f.duration_ms) ||
          f.duration_ms < 1 || f.duration_ms > 60_000) {
        throw new Error("ZIP 帧清单包含重复、缺失或时长无效的条目。");
      }
      declared.add(f.path);
      return { name: f.path, blob: new Blob([new Uint8Array(files[f.path])], { type: "image/png" }), durationMs: f.duration_ms };
    });
    return { items, loop: manifest.loop !== false, size: manifest.size };
  }
  const names = Object.keys(files).filter(n => /\.png$/i.test(n)).sort(naturalOrder.compare);
  if (!names.length) throw new Error("ZIP 中没有 PNG 帧。");
  const ms = uniformDurations(names.length, fps);
  return {
    items: names.map((name, i) => ({ name, blob: new Blob([new Uint8Array(files[name])], { type: "image/png" }), durationMs: ms[i] })),
    loop: true,
    size: undefined,
  };
}

export function sequenceWriter(size: [number, number], loop: boolean) {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const frames: SequenceManifest["frames"] = [];
  let failure: Error | undefined;
  const zip = new Zip((error, bytes) => {
    if (error) failure = error;
    else chunks.push(new Uint8Array(bytes));
  });
  function add(path: string, bytes: Uint8Array) {
    const file = new ZipPassThrough(path);
    zip.add(file);
    file.push(bytes, true);
    if (failure) throw failure;
  }
  return {
    push(png: Uint8Array, durationMs: number) {
      const path = `frames/${String(frames.length + 1).padStart(5, "0")}.png`;
      add(path, png);
      frames.push({ path, duration_ms: durationMs });
    },
    finish() {
      const manifest: SequenceManifest = { version: 1, size, loop, frames };
      add("animation.json", strToU8(JSON.stringify(manifest, null, 2) + "\n"));
      zip.end();
      if (failure) throw failure;
      return new Blob(chunks, { type: "application/zip" });
    },
  };
}
