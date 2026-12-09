import { parseRecipe } from "./recipes";
import type { RecipeFile } from "./types";

/** A picked file with its path inside the chosen folder ("" parts are dropped). */
export interface Picked {
  file: File;
  path: string;
}

export interface ImportOptions {
  durationMs?: number[];
  loop?: boolean;
  name?: string;
}

export interface ImportPlan {
  /** Image, ZIP or animated WebP files in the order they become frames. */
  media: File[];
  kind: "none" | "still" | "images" | "zip" | "animated";
  options: ImportOptions;
  /** The sidecar that supplied order and timing, e.g. "source.json". */
  manifest?: { name: string; fps?: number; loop?: boolean };
  recipe?: { name: string; data: RecipeFile };
  ignored: { name: string; reason: string }[];
  notes: string[];
  /** Reason the selection cannot be imported as is. */
  blocking?: string;
  /** Whether the frame-rate field affects the result. */
  needsFps: boolean;
}

// Same order as sequence.ts; kept local so the page bundle does not pull in the ZIP codec.
const naturalOrder = new Intl.Collator("zh-CN", { numeric: true, sensitivity: "base" });
const imageExt = /\.(png|jpe?g|webp|gif)$/i;
const jsonLimit = 20 * 1024 * 1024;
const systemFiles = new Set(["thumbs.db", "desktop.ini"]);

export function pickedFrom(files: Iterable<File>): Picked[] {
  return Array.from(files, file => ({ file, path: file.webkitRelativePath || file.name }));
}

const base = (path: string) => path.slice(path.lastIndexOf("/") + 1);

function ignoreReason(picked: Picked): string | null {
  const name = base(picked.path).toLowerCase();
  if (name.startsWith(".") || systemFiles.has(name)) return "系统文件";
  if (picked.file.size === 0) return "空文件或文件夹";
  if (/\.apng$/i.test(name)) return "APNG 请先转成动画 WebP、GIF 或 PNG 序列";
  if (/\.(mp4|mov|webm|mkv|avi)$/i.test(name)) return "视频请先导出为 PNG 序列";
  return null;
}

function seconds(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
  if (typeof value !== "string") return undefined;
  const [n, d = "1"] = value.split("/");
  const result = Number(n) / Number(d);
  return Number.isFinite(result) && result > 0 ? result : undefined;
}

interface Manifest {
  name: string;
  paths: string[];
  /** Frame lengths in seconds when the sidecar records them. */
  lengths?: number[];
  fps?: number;
  loop?: boolean;
  label?: string;
}

function readManifest(name: string, value: Record<string, unknown>): Manifest | null {
  const frames = value.frames;
  if (!Array.isArray(frames) || !frames.length) return null;
  const paths: string[] = [];
  const lengths: number[] = [];
  for (const row of frames) {
    if (typeof row !== "object" || row === null || typeof (row as { path?: unknown }).path !== "string") return null;
    const frame = row as { path: string; duration_ms?: unknown; duration?: unknown };
    paths.push(frame.path.replace(/^\.\//, ""));
    const ms = typeof frame.duration_ms === "number" ? frame.duration_ms / 1000 : undefined;
    const length = ms && ms > 0 ? ms : seconds(frame.duration);
    if (length) lengths.push(length);
  }
  const fps = typeof value.fps === "number" && value.fps >= 1 && value.fps <= 120 ? value.fps : undefined;
  const provenance = value.provenance as { loop?: unknown } | undefined;
  const loop = typeof value.loop === "boolean" ? value.loop
    : typeof provenance?.loop === "boolean" ? provenance.loop : undefined;
  return {
    name, paths, fps, loop,
    lengths: lengths.length === paths.length ? lengths : undefined,
    label: typeof value.label === "string" && value.label.trim() ? value.label.trim() : undefined,
  };
}

/** Round on the running total so 1/24 s frames stay on the real clock (42, 41, 42 ms…). */
export function roundedDurations(lengths: number[]): number[] {
  let start = 0, at = 0;
  return lengths.map(length => {
    at += length * 1000;
    const end = Math.max(start + 1, Math.round(at));
    const ms = end - start;
    start = end;
    return ms;
  });
}

function matchManifest(manifest: Manifest, images: Picked[]) {
  const byBase = new Map<string, Picked[]>();
  for (const image of images) byBase.set(base(image.path), [...(byBase.get(base(image.path)) ?? []), image]);
  const used = new Set<Picked>();
  const order: { image: Picked; at: number }[] = [];
  manifest.paths.forEach((path, at) => {
    const exact = images.find(i => !used.has(i) && (i.path === path || i.path.endsWith("/" + path)));
    const same = byBase.get(base(path));
    const image = exact ?? (same?.length === 1 && !used.has(same[0]) ? same[0] : undefined);
    if (!image) return;
    used.add(image);
    order.push({ image, at });
  });
  return { order, complete: used.size === images.length };
}

function folderName(images: Picked[]) {
  const dirs = new Set(images.map(i => i.path.includes("/") ? i.path.slice(0, i.path.lastIndexOf("/")) : ""));
  if (dirs.size !== 1) return undefined;
  const dir = [...dirs][0];
  const parts = dir.split("/").filter(Boolean);
  // "frames/", "raw/" and "source/" say little; name the clip after the parent when there is one.
  const generic = /^(frames?|raw|source|images?|png|output|sequence)$/i;
  const last = parts[parts.length - 1];
  if (!last) return undefined;
  return generic.test(last) && parts.length > 1 ? `${parts[parts.length - 2]} · ${last}` : last;
}

export async function planImport(picks: Picked[], hasClip: boolean): Promise<ImportPlan> {
  const plan: ImportPlan = { media: [], kind: "none", options: {}, ignored: [], notes: [], needsFps: false };
  const images: Picked[] = [], zips: Picked[] = [], manifests: Manifest[] = [], recipes: string[] = [];
  for (const picked of picks) {
    const name = picked.path;
    const skip = ignoreReason(picked);
    if (skip) { plan.ignored.push({ name, reason: skip }); continue; }
    if (imageExt.test(name)) { images.push(picked); continue; }
    if (/\.zip$/i.test(name)) { zips.push(picked); continue; }
    if (!/\.json$/i.test(name)) { plan.ignored.push({ name, reason: "不支持的格式" }); continue; }
    if (picked.file.size > jsonLimit) { plan.ignored.push({ name, reason: "JSON 过大，不是配方或帧清单" }); continue; }
    let value: unknown;
    try { value = JSON.parse(await picked.file.text()); }
    catch { plan.ignored.push({ name, reason: "不是有效的 JSON" }); continue; }
    const record = typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
    if (record?.schema === "muxian.recipe/1") {
      recipes.push(name);
      try { plan.recipe ??= { name, data: parseRecipe(record) }; }
      catch (error) { plan.blocking = `${name}：${error instanceof Error ? error.message : "配方无法读取。"}`; }
      continue;
    }
    const manifest = record && readManifest(name, record);
    if (manifest) manifests.push(manifest);
    else plan.ignored.push({ name, reason: "不是配方或帧清单，已跳过" });
  }

  if (recipes.length > 1) plan.blocking = `一次只能应用一份配方：${recipes.join("、")}。请只保留一份。`;
  if (zips.length > 1) plan.blocking = `一次只能导入一个序列 ZIP：${zips.map(z => z.path).join("、")}。`;
  else if (zips.length && images.length) {
    plan.blocking = `序列 ZIP（${zips[0].path}）请单独导入，不要与图片混选；可以附带一份配方。`;
  }
  if (plan.blocking) return plan;

  if (zips.length) {
    plan.kind = "zip";
    plan.media = [zips[0].file];
    plan.needsFps = true;
    for (const m of manifests) plan.ignored.push({ name: m.name, reason: "ZIP 内的 animation.json 会自动使用" });
  } else if (images.length === 1) {
    plan.kind = /\.(webp|gif)$/i.test(images[0].path) ? "animated" : "still";
    plan.media = [images[0].file];
    for (const m of manifests) plan.ignored.push({ name: m.name, reason: "单张图片不需要帧清单" });
  } else if (images.length > 1) {
    plan.kind = "images";
    // Use the sidecar that names the most picked images; other images in the folder
    // (atlas.png, preview.webp…) are left out instead of breaking the frame size check.
    const matches = manifests.map(manifest => ({ manifest, ...matchManifest(manifest, images) }));
    const best = matches.reduce<(typeof matches)[number] | undefined>(
      (top, m) => m.order.length >= 2 && m.order.length > (top?.order.length ?? 0) ? m : top, undefined);
    let chosen: { manifest: Manifest; order: Picked[]; lengths?: number[] } | undefined;
    if (best) {
      const { manifest, order } = best;
      chosen = { manifest, order: order.map(o => o.image), lengths: manifest.lengths && order.map(o => manifest.lengths![o.at]) };
      const missing = manifest.paths.length - order.length;
      if (missing) plan.notes.push(`${base(manifest.name)} 中有 ${missing} 帧未选择，按已选的 ${order.length} 帧导入。`);
      const listed = new Set(chosen.order);
      for (const image of images) if (!listed.has(image)) plan.ignored.push({ name: image.path, reason: `不在 ${base(manifest.name)} 中` });
    }
    for (const m of matches) {
      if (m === best) continue;
      plan.ignored.push({ name: m.manifest.name, reason: best ? `已按 ${base(best.manifest.name)} 导入` : "列出的帧不在所选图片中" });
    }
    if (chosen) {
      const { manifest } = chosen;
      plan.media = chosen.order.map(i => i.file);
      const lengths = chosen.lengths ?? (manifest.fps ? chosen.order.map(() => 1 / manifest.fps!) : undefined);
      if (lengths) plan.options.durationMs = roundedDurations(lengths);
      else plan.needsFps = true;
      plan.options.loop = manifest.loop;
      plan.options.name = manifest.label;
      const fps = lengths ? lengths.length / lengths.reduce((a, b) => a + b, 0) : undefined;
      plan.manifest = { name: base(manifest.name), fps, loop: manifest.loop };
    } else {
      plan.media = [...images].sort((a, b) => naturalOrder.compare(a.path, b.path)).map(i => i.file);
      plan.needsFps = true;
    }
    plan.options.name ??= folderName(chosen?.order ?? images);
  }

  if (!plan.media.length && !plan.recipe) {
    plan.blocking = picks.length ? "所选内容里没有可导入的图片、序列 ZIP 或配方。" : undefined;
  } else if (!plan.media.length && !hasClip) {
    plan.blocking = "配方需要配合素材使用：请同时选择原素材，或先载入素材再导入配方。";
  }
  return plan;
}
