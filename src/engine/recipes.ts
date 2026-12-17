import { alphaFields, asHex, defaults, fields, parseHex, unmixFields } from "./key.js";
import type { Clip, Recipe, RecipeFile, Settings } from "./types";

export interface Preset {
  id: string;
  title: string;
  detail: string;
  settings: Settings;
}

const unmix: Settings = { ...defaults("#04ed0d"), mode: "unmix" };

/**
 * The two flavours of the 自动 card. Only one is shown, chosen by the first-run scenario:
 * "auto" keeps semi-transparency on green and blue screens, "auto-hard" keeps hard chroma edges.
 */
export type AutoId = "auto" | "auto-hard";
export const isAuto = (id: string | undefined): id is AutoId => id === "auto" || id === "auto-hard";

export const presets: readonly Preset[] = [
  {
    id: "auto",
    title: "自动",
    detail: "按检测到的背景色选方案：绿幕、蓝幕保留半透明，洋红用“洋红 · 保紫”，黄底用“黄幕”，透明底保留原有透明。",
    settings: unmix,
  },
  {
    id: "auto-hard",
    title: "自动 · 硬边",
    detail: "按检测到的背景色选色键，保持清晰硬边：绿底用“绿幕”，蓝底按背景色做色键，洋红用“洋红 · 保紫”，黄底用“黄幕”，透明底保留原有透明。",
    settings: defaults("#04ed0d"),
  },
  {
    id: "unmix",
    title: "保留半透明",
    detail: "适合插画、特效：纱、烟、水花、玻璃、发丝保留半透明，背景色去得干净，背景亮度不均也能抠匀。跟随检测到的背景色，绿幕、蓝幕效果最好；边缘偏柔，像素风要硬边请用色键卡片。",
    settings: unmix,
  },
  { id: "green", title: "绿幕", detail: "色键，适合像素风、硬边角色和卡通描边：常规绿底，轮廓清晰，保留深色描边。纱、烟这类半透明会变实或被抠掉。", settings: defaults("#04ed0d") },
  {
    id: "magenta-protect",
    title: "洋红 · 保紫",
    detail: "推荐用于洋红底。缩窄色域，紫色披风、描边不会被误抠。",
    settings: { ...defaults("#e603bb"), hue: 14, sat: 82, value: 66, soft: 12, spill: 40 },
  },
  { id: "magenta", title: "洋红 · 宽", detail: "色域更宽，抠得更干净，但紫色、粉色部分可能被一起抠掉。", settings: defaults("#e603bb") },
  { id: "yellow", title: "黄幕", detail: "色键，高亮黄底，轮廓清晰。", settings: defaults("#f4ef00") },
  { id: "alpha", title: "保留透明", detail: "素材已经是透明底时使用，只保留原有透明度，不做色键。", settings: defaults(null) },
];

const numeric = [...fields, ...alphaFields, ...unmixFields];

export function normalize(candidate: Partial<Settings> | undefined, seed: Settings): Settings {
  const result = { ...seed };
  for (const field of numeric) {
    const value = candidate?.[field.key];
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    result[field.key] = Math.min(field.max, Math.max(field.min, field.step === 1 ? Math.round(value) : value));
  }
  const color = parseHex(candidate?.color);
  if (color) result.color = asHex(color);
  if (typeof candidate?.enabled === "boolean") result.enabled = candidate.enabled;
  if (candidate?.mode === "chroma" || candidate?.mode === "unmix") result.mode = candidate.mode;
  return result;
}

export interface AutoChoice {
  /** The card the automatic choice equals, if any. */
  preset?: Preset;
  settings: Settings;
  /** What was chosen, e.g. "半透明 · 绿幕". */
  label: string;
  /** Why, and what to pick instead when it does not suit the clip. */
  reason: string;
}

/**
 * What the 自动 card uses for a detected screen. Green and blue keep semi-transparency;
 * magenta and yellow keep their chroma presets, because unmixing them would also thin out
 * purple and orange costumes; a transparent source keeps its alpha.
 */
export function resolveAuto(screen: Clip["screen"], hard = false): AutoChoice {
  const byId = (id: string) => presets.find(p => p.id === id)!;
  const rgb = parseHex(screen);
  if (!rgb) {
    return { preset: byId("alpha"), settings: byId("alpha").settings, label: "保留透明",
      reason: "没有检测到统一的背景色（透明底，或背景不是纯色），只保留原有透明度。要去背景请用「从画面取色」，或选一张背景卡片。" };
  }
  const color = asHex(rgb);
  const [h, s, v] = hueSatVal(rgb);
  const pick = (id: string, label: string, reason: string) =>
    ({ preset: byId(id), settings: { ...byId(id).settings, color }, label, reason });
  const see = "纱、烟、发丝会保留半透明。像素风素材想要硬边，可在「怎么选」里把使用场景改成像素风";
  // Same bounds as suggestedScreen, so every detected screen reaches a colour branch.
  if (s >= 0.35 && v * 255 >= 60) {
    if (hard && h >= 75 && h < 175) {
      return pick("green", "绿幕（色键）", "背景是绿色，按你选的像素风、硬边场景用色键，轮廓清晰。纱、烟要保留半透明时改选「保留半透明」。");
    }
    if (hard && h >= 175 && h < 265) {
      return { settings: defaults(color), label: "蓝幕（色键）",
        reason: "背景是蓝色，按你选的像素风、硬边场景用色键，轮廓清晰。纱、烟要保留半透明时改选「保留半透明」。" };
    }
    if (h >= 75 && h < 175) return pick("unmix", "半透明 · 绿幕", "背景是绿色，" + see + "，或改选「绿幕」。");
    if (h >= 175 && h < 265) return pick("unmix", "半透明 · 蓝幕", "背景是蓝色，" + see + "。");
    if (h >= 265 && h < 345) {
      return pick("magenta-protect", "洋红 · 保紫", "背景是洋红色，用色键并保护紫色，披风、描边不会被误抠。");
    }
    if (h >= 32 && h < 75) return pick("yellow", "黄幕", "背景是黄色，用色键，橙色、金色部分不会变半透明。");
  }
  // Grey, red or orange backdrops: the plain chroma keyer tuned to that colour.
  return { settings: defaults(color), label: "色键",
    reason: "背景不是常见的绿、蓝、洋红或黄色，按当前背景色做色键。" };
}

function suggestedSettings(clip: Clip) {
  const suggested = presets.find(p => p.id === clip.suggested);
  return suggested && normalize(suggested.settings.enabled && clip.screen ? { ...suggested.settings, color: clip.screen } : suggested.settings, defaults(clip.screen));
}

/** Demos start from their catalog suggestion; anything the user brings starts on 自动. */
export function initialRecipe(clip: Clip, auto: AutoId = "auto"): Recipe {
  const shared = suggestedSettings(clip);
  return shared ? { shared, overrides: {}, preset: clip.suggested }
    : { shared: resolveAuto(clip.screen, auto === "auto-hard").settings, overrides: {}, preset: auto };
}

export function sameSettings(a: Settings, b: Settings) {
  return a.enabled === b.enabled && a.mode === b.mode && a.color.toLowerCase() === b.color.toLowerCase() &&
    numeric.every(f => Math.abs(a[f.key] - b[f.key]) < 1e-9);
}

/** `screen` undefined means no clip is loaded yet, so the screen is still unknown. */
type Screen = Clip["screen"] | undefined;

/** The card these values equal. 自动 only counts when it was the card chosen (`base`). */
export function matchPreset(settings: Settings, screen: Screen, custom: readonly Preset[], base?: string) {
  return [...presets, ...custom].find(p => (!isAuto(p.id) || base === p.id) && sameSettings(settingsForPreset(p, screen), settings));
}

/** Which preset card to highlight, and whether its values were changed by hand since. */
export function presetState(settings: Settings, screen: Screen, base: string | undefined, custom: readonly Preset[]) {
  const known = [...presets, ...custom].find(p => p.id === base);
  const baseSettings = known && settingsForPreset(known, screen);
  // 自动 and the card it picked hold the same values; keep the one the user chose lit.
  if (baseSettings && sameSettings(baseSettings, settings)) return { id: known.id, adjusted: false };
  const exact = matchPreset(settings, screen, custom, base);
  if (exact) return { id: exact.id, adjusted: false };
  return { id: known?.id, adjusted: true, base: baseSettings };
}

/** A stored recipe nobody has tuned: one preset as is, no single-frame overrides. */
export function untouched(recipe: Recipe | undefined, screen: Clip["screen"]) {
  return !!recipe && !Object.keys(recipe.overrides).length && !!matchPreset(recipe.shared, screen, [], recipe.preset);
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

export function settingsForPreset(preset: Preset, screen: Screen): Settings {
  if (isAuto(preset.id)) return screen === undefined ? preset.settings : resolveAuto(screen, preset.id === "auto-hard").settings;
  const c = parseHex(screen), p = parseHex(preset.settings.color);
  // Unmixing works on any saturated screen colour, so this card always follows the screen.
  if (preset.id === "unmix" && c) return { ...preset.settings, color: asHex(c) };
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
    ...(recipe.preset ? { preset: recipe.preset } : {}),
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
    ...(typeof value.preset === "string" ? { preset: value.preset } : {}),
  };
}

export function importRecipe(clip: Clip, file: RecipeFile) {
  // Recipes from before the unmix mode have no mode and were keyed with chroma; keys a file
  // leaves out are filled as before 自动 existed.
  const mode = file.settings.mode === "unmix" ? "unmix" : "chroma";
  const shared = normalize({ ...file.settings, mode }, suggestedSettings(clip) ?? defaults(clip.screen));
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
    recipe: { shared, overrides, ...(file.preset ? { preset: file.preset } : {}) },
    skipped,
    frame: Math.max(0, Math.min(clip.frames.length - 1, file.frame)),
  };
}

/**
 * Recipes and presets saved in localStorage by any earlier version: drops malformed entries
 * and fills settings added since (an old recipe without `mode` keeps chroma keying).
 */
export function readStoredRecipes(value: unknown): Record<string, Recipe> {
  if (!object(value)) return {};
  const result: Record<string, Recipe> = {};
  for (const [id, row] of Object.entries(value)) {
    if (!object(row) || !object(row.shared)) continue;
    const shared = normalize(row.shared as Partial<Settings>, defaults(null));
    const overrides: Record<number, Settings> = {};
    if (object(row.overrides)) for (const [index, values] of Object.entries(row.overrides)) {
      if (object(values) && /^\d+$/.test(index)) overrides[Number(index)] = normalize(values as Partial<Settings>, shared);
    }
    result[id] = { shared, overrides, ...(typeof row.preset === "string" ? { preset: row.preset } : {}) };
  }
  return result;
}

export function readStoredPresets(value: unknown): Preset[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(row => object(row) && typeof row.id === "string" && typeof row.title === "string" && object(row.settings)
    ? [{
      id: row.id, title: row.title, detail: typeof row.detail === "string" ? row.detail : "我保存的预设。",
      settings: normalize(row.settings as Partial<Settings>, defaults(null)),
    }]
    : []);
}
