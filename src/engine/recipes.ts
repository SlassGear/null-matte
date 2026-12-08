import { alphaFields, asHex, defaults, fields, parseHex } from "./key.js";
import type { Clip, Recipe, RecipeFile, Settings } from "./types";

export interface Preset {
  id: string;
  title: string;
  detail: string;
  settings: Settings;
}

export const presets: readonly Preset[] = [
  { id: "green", title: "绿幕", detail: "常规绿底，保留深色轮廓。", settings: defaults("#04ed0d") },
  {
    id: "magenta-protect",
    title: "洋红 · 保紫",
    detail: "推荐用于洋红底。缩窄色域，紫色披风、描边不会被误抠。",
    settings: { ...defaults("#e603bb"), hue: 14, sat: 82, value: 66, soft: 12, spill: 40 },
  },
  { id: "magenta", title: "洋红 · 宽", detail: "色域更宽，抠得更干净，但紫色、粉色部分可能被一起抠掉。", settings: defaults("#e603bb") },
  { id: "yellow", title: "黄幕", detail: "高亮黄底。", settings: defaults("#f4ef00") },
  { id: "alpha", title: "保留透明", detail: "素材已经是透明底时使用，只保留原有透明度，不做色键。", settings: defaults(null) },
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
  const shared = suggested
    ? normalize(suggested.settings.enabled && clip.screen ? { ...suggested.settings, color: clip.screen } : suggested.settings, defaults(clip.screen))
    : defaults(clip.screen);
  return { shared, overrides: {}, preset: suggested?.id ?? matchPreset(shared, clip.screen, [])?.id };
}

export function sameSettings(a: Settings, b: Settings) {
  return a.enabled === b.enabled && a.color.toLowerCase() === b.color.toLowerCase() &&
    [...fields, ...alphaFields].every(f => Math.abs(a[f.key] - b[f.key]) < 1e-9);
}

export function matchPreset(settings: Settings, screen: Clip["screen"], custom: readonly Preset[]) {
  return [...presets, ...custom].find(p => sameSettings(settingsForPreset(p, screen), settings));
}

/** Which preset card to highlight, and whether its values were changed by hand since. */
export function presetState(settings: Settings, screen: Clip["screen"], base: string | undefined, custom: readonly Preset[]) {
  const exact = matchPreset(settings, screen, custom);
  if (exact) return { id: exact.id, adjusted: false };
  const known = [...presets, ...custom].find(p => p.id === base);
  return { id: known?.id, adjusted: true, base: known && settingsForPreset(known, screen) };
}

/** A stored recipe nobody has tuned: one preset as is, no single-frame overrides. */
export function untouched(recipe: Recipe | undefined, screen: Clip["screen"]) {
  return !!recipe && !Object.keys(recipe.overrides).length && !!matchPreset(recipe.shared, screen, []);
}

function hueSatVal([r, g, b]: [number, number, number]) {
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, max ? d / max : 0, max / 255];
}

/**
 * Whether a detected screen is the same backdrop as a preset's colour. Saturated screens of the
 * same hue count too, so bright magenta #fe04f9 still uses the magenta presets.
 */
export function sameScreen(c: [number, number, number], p: [number, number, number]) {
  if (c.reduce((sum, n, i) => sum + (n - p[i]) ** 2, 0) <= 4096) return true;
  const [ch, cs, cv] = hueSatVal(c), [ph, ps, pv] = hueSatVal(p);
  const gap = Math.min(Math.abs(ch - ph), 360 - Math.abs(ch - ph));
  return gap <= 20 && cs >= 0.6 && ps >= 0.6 && cv >= 0.6 && pv >= 0.6;
}

export function settingsForPreset(preset: Preset, screen: Clip["screen"]): Settings {
  const c = parseHex(screen), p = parseHex(preset.settings.color);
  const near = !preset.id.startsWith("custom-") && preset.settings.enabled && c && p && sameScreen(c, p);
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
