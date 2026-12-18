import { hashBytes } from "@/engine/media";
import type { Clip, Frame } from "@/engine/types";

export interface Demo {
  id: string;
  title: string;
  detail: string;
  screen: string;
  suggested: string;
  width: number;
  height: number;
  loop: boolean;
  poster: string;
  /** List heading: pixel art keyed with hard edges, or illustrations that keep semi-transparency. */
  group?: "pixel" | "illustration";
  frames: { path: string; hash: string; durationMs: number; sourceFrame: number }[];
}

export function demoUrl(path: string) {
  return import.meta.env.BASE_URL + "demos/" + path;
}

export async function getDemos(signal?: AbortSignal): Promise<Demo[]> {
  const response = await fetch(demoUrl("catalog.json"), { signal });
  if (!response.ok) throw new Error("示例目录暂时无法读取，可继续导入本地素材。");
  const catalog = await response.json() as { demos: Demo[] };
  return catalog.demos;
}

export async function loadDemo(demo: Demo, signal: AbortSignal, progress: (done: number, total: number) => void): Promise<Clip> {
  const frames: Frame[] = [];
  for (const row of demo.frames) {
    const response = await fetch(demoUrl(row.path), { signal });
    if (!response.ok) throw new Error("示例帧无法读取。");
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (hashBytes(bytes) !== row.hash) throw new Error("示例帧校验失败，请刷新重试。");
    frames.push({ name: `原片帧 ${row.sourceFrame}`, hash: row.hash, durationMs: row.durationMs,
      blob: new Blob([bytes], { type: "image/png" }) });
    progress(frames.length, demo.frames.length);
  }
  return { id: demo.id, name: demo.title, width: demo.width, height: demo.height, loop: demo.loop,
    screen: demo.screen, suggested: demo.suggested, frames };
}
