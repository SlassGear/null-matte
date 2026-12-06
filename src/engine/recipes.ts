import { alphaFields, asHex, defaults, fields, parseHex } from "./key.js";
import type { Clip, Recipe, RecipeFile, Settings } from "./types";

export interface Preset {
  id: string;
  title: string;
  detail: string;
  settings: Settings;
}

export const presets: readonly Preset[] = [
  { id: "green", title: "绿幕", detail: "常规绿底、保留深色轮廓", settings: defaults("#04ed0d") },
  { id: "magenta", title: "洋红", detail: "常规洋红底、清理边缘串色", settings: defaults("#e603bb") },
  {
    id: "magenta-protect",
    title: "洋红 · 保紫",
    detail: "缩窄色域，减少紫色披风和描边误抠",
    settings: { ...defaults("#e603bb"), hue: 14, sat: 76, value: 50, soft: 12 },
  },
  { id: "yellow", title: "黄幕", detail: "高亮黄底", settings: defaults("#f4ef00") },
  { id: "alpha", title: "保留原 Alpha", detail: "已透明素材通过，保留已有透明度", settings: defaults(null) },
];

export function normalize(candidate: Partial<Settings> | undefined, seed: Settings): Settings {
  const result = { ...seed };
  for (const field of [...fields, ...alphaFields]) {
    const value = candidate?.[field.key];
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    result[field.key] = Math.min(field.max, Math.max(field.min, field.step === 1 ? Math.round(value) : value));
  }
  const color = parseHex(candidate?.color);
  if (color) result.color = asHex(color);
  if (typeof candidate?.enabled === "boolean") result.enabled = candidate.enabled;
  return result;
}

export function initialRecipe(clip: Clip): Recipe {
  const suggested = presets.find(p => p.id === clip.suggested);
  return {
    shared: suggested
      ? normalize(suggested.settings.enabled && clip.screen ? { ...suggested.settings, color: clip.screen } : suggested.settings, defaults(clip.screen))
      : defaults(clip.screen),
    overrides: {},
  };
}

export function settingsForPreset(preset: Preset, screen: Clip["screen"]): Settings {
  const c = parseHex(screen), p = parseHex(preset.settings.color);
  const near = !preset.id.startsWith("custom-") && preset.settings.enabled && c && p &&
    c.reduce((sum, n, i) => sum + (n - p[i]) ** 2, 0) <= 4096;
  return near ? { ...preset.settings, color: asHex(c) } : preset.settings;
}

export function exportRecipe(clip: Clip, recipe: Recipe, frame: number): RecipeFile {
  return {
    schema: "muxian.recipe/1",
    clip: clip.id,
    name: clip.name,
    frame,
    settings: recipe.shared,
    overrides: clip.frames.flatMap((image, index) => recipe.overrides[index]
      ? [{ index, image: image.hash, settings: recipe.overrides[index] }]
      : []),
  };
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseRecipe(value: unknown): RecipeFile {
  if (!object(value) || value.schema !== "muxian.recipe/1" || !object(value.settings)) {
    throw new Error("不是支持的配方 JSON（muxian.recipe/1）。");
  }
  const rawOverrides = value.overrides ?? [];
  if (!Array.isArray(rawOverrides)) throw new Error("配方的逐帧设置不是有效列表。");
  const overrides = rawOverrides.map(row => {
    if (!object(row) || typeof row.index !== "number" || !Number.isInteger(row.index) ||
        row.index < 0 || typeof row.image !== "string" || !object(row.settings)) {
      throw new Error("配方包含无效的逐帧设置。");
    }
    return { index: row.index, image: row.image, settings: row.settings as Partial<Settings> };
  });
  return {
    schema: "muxian.recipe/1",
    clip: typeof value.clip === "string" ? value.clip : "",
    name: typeof value.name === "string" ? value.name : "导入配方",
    frame: typeof value.frame === "number" && Number.isInteger(value.frame) ? value.frame : 0,
    settings: value.settings as Partial<Settings>,
    overrides,
  };
}

export function importRecipe(clip: Clip, file: RecipeFile) {
  const shared = normalize(file.settings, initialRecipe(clip).shared);
  const overrides: Record<number, Settings> = {};
  let skipped = 0;
  const matches = new Map<string, number[]>();
  clip.frames.forEach((f, i) => matches.set(f.hash, [...(matches.get(f.hash) ?? []), i]));
  for (const row of file.overrides) {
    const candidates = matches.get(row.image);
    const index = clip.frames[row.index]?.hash === row.image
      ? row.index
      : candidates?.length === 1 ? candidates[0] : undefined;
    if (index === undefined || overrides[index]) { skipped++; continue; }
    overrides[index] = normalize(row.settings, shared);
  }
  return {
    recipe: { shared, overrides },
    skipped,
    frame: Math.max(0, Math.min(clip.frames.length - 1, file.frame)),
  };
}
