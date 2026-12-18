import { alphaFields, asHex, defaults, fields, parseHex, unmixFields } from "./key.js";
import type { Clip, Recipe, RecipeFile, Settings } from "./types";

export interface Preset {
  id: string;
  title: string;
  detail: string;
  settings: Settings;
}

/** The four ways to key, shown first; each has its own sliders. */
export type Method = "auto" | "unmix" | "chroma" | "alpha";

const unmix: Settings = { ...defaults("#04ed0d"), mode: "unmix" };
/** 干净 differs from 保真 only by 边缘去色; 70 matched the reference app's grey edges. */
const CLEAN_DECOLOR = 70;

/**
 * The 自动 method and its three effects. "auto" and "auto-hard" are also what the first-run
 * scenario picks; "auto-clean" is only chosen by hand.
 */
export type AutoId = "auto" | "auto-clean" | "auto-hard";
export const isAuto = (id: string | undefined): id is AutoId => id === "auto" || id === "auto-clean" || id === "auto-hard";

export const presets: readonly Preset[] = [
  { id: "auto", title: "自动 · 保真", detail: "按背景色挑选方式，绿底、蓝底用「半透明 · 保真」。", settings: unmix },
  { id: "auto-clean", title: "自动 · 干净", detail: "按背景色挑选方式，绿底、蓝底用「半透明 · 干净」。", settings: { ...unmix, decolor: CLEAN_DECOLOR } },
  { id: "auto-hard", title: "自动 · 硬边", detail: "按背景色挑选方式，绿底、蓝底也用色键，保持硬边。", settings: defaults("#04ed0d") },
  {
    id: "unmix", title: "半透明 · 保真",
    detail: "纱、烟、水花、玻璃、发丝保留半透明，发梢保留原本颜色。",
    settings: unmix,
  },
  {
    id: "unmix-clean", title: "半透明 · 干净",
    detail: "同样保留半透明，实心物体旁的半透明边缘压成暗灰，放到任何背景上都没有色边；发梢会偏灰。",
    settings: { ...unmix, decolor: CLEAN_DECOLOR },
  },
  {
    id: "chroma", title: "色键",
    detail: "硬边，给像素图、序列帧、卡通描边用：只分透明和不透明，轮廓清晰。按背景色套用参数。",
    settings: defaults("#04ed0d"),
  },
  {
    id: "magenta-protect", title: "色键 · 保紫",
    detail: "洋红底推荐：缩窄色域，紫色披风、描边不会被误抠。",
    settings: { ...defaults("#e603bb"), hue: 14, sat: 82, value: 66, soft: 12, spill: 40 },
  },
  { id: "alpha", title: "不去背景", detail: "素材已经是透明底时使用，只保留原有透明度，不做抠图。", settings: defaults(null) },
];

/**
 * Cards of earlier versions, as the ids they were saved under. 绿幕, 黄幕 and 洋红 · 宽 were the
 * chroma keyer with each colour's defaults, which the 色键 method now picks from the screen.
 */
const legacy: Record<string, string> = { green: "chroma", yellow: "chroma", magenta: "chroma" };
export const canonicalPreset = (id: string) => legacy[id] ?? id;

export const methods: readonly { id: Method; title: string; detail: string }[] = [
  { id: "auto", title: "自动", detail: "按背景色挑选" },
  { id: "unmix", title: "半透明", detail: "插画 · 特效" },
  { id: "chroma", title: "色键", detail: "硬边 · 像素图" },
  { id: "alpha", title: "不去背景", detail: "已是透明底" },
];

export interface Effect {
  /** The preset this effect applies. */
  id: string;
  title: string;
  tag?: string;
  hint: string;
}

const autoEffects: Effect[] = [
  { id: "auto", title: "保真", hint: "绿底、蓝底用半透明：纱、烟、发丝保留半透明，发梢保留原本颜色。" },
  { id: "auto-clean", title: "干净", hint: "绿底、蓝底用半透明，实心物体旁的半透明边缘压成暗灰，放到任何背景都没有色边；发梢会偏灰。" },
  { id: "auto-hard", title: "硬边", tag: "像素图", hint: "给像素图用：像素画、序列帧动画、卡通描边只分透明和不透明，轮廓清晰、不发虚，绿底、蓝底也改用色键。插画里的纱、烟、水花、发丝会变实或被抠掉，这类素材请用「保真」或「干净」。" },
];
const unmixEffects: Effect[] = [
  { id: "unmix", title: "保真", hint: "发梢、边缘保留原本颜色，最接近原图。" },
  { id: "unmix-clean", title: "干净", hint: "实心物体旁的半透明边缘压成暗灰，放到任何背景都没有色边；发梢会偏灰。离主体远的烟、纱保留颜色。" },
];
const magentaEffects: Effect[] = [
  { id: "magenta-protect", title: "保紫", tag: "推荐", hint: "缩窄色域，紫色披风、描边不会被误抠。" },
  { id: "chroma", title: "宽", hint: "色域更宽，抠得更干净，但紫色、粉色部分可能被一起抠掉。" },
];

export type ScreenKind = "green" | "blue" | "magenta" | "yellow" | "other";

/** The backdrop family of a detected screen; null when there is none (transparent or mixed). */
export function screenKind(screen: Screen): ScreenKind | null {
  const rgb = parseHex(screen);
  if (!rgb) return null;
  const [h, s, v] = hueSatVal(rgb);
  // Same bounds as suggestedScreen, so every detected screen reaches a colour branch.
  if (s < 0.35 || v * 255 < 60) return "other";
  return h >= 75 && h < 175 ? "green" : h >= 175 && h < 265 ? "blue" : h >= 265 && h < 345 ? "magenta"
    : h >= 32 && h < 75 ? "yellow" : "other";
}

/** Magenta is the only screen where 色键 has two effects. */
const magentaScreen = (screen: Screen) => screenKind(screen) === "magenta";

/** The effects offered next to a method; empty when the method has only one. */
export function effectsFor(method: Method | undefined, screen: Screen): Effect[] {
  if (method === "auto") return autoEffects;
  if (method === "unmix") return unmixEffects;
  if (method === "chroma" && magentaScreen(screen)) return magentaEffects;
  return [];
}

/** The preset a method starts from; 自动 uses the scenario's flavour. */
export function methodPreset(method: Method, screen: Screen, auto: AutoId = "auto") {
  const id = method === "auto" ? auto : method === "chroma" ? (magentaScreen(screen) ? "magenta-protect" : "chroma") : method;
  return presets.find(p => p.id === id)!;
}

/** Which method a preset (or, for my presets, its values) belongs to. */
export function methodOf(id: string | undefined, settings: Settings): Method {
  if (isAuto(id)) return "auto";
  if (id === "unmix" || id === "unmix-clean") return "unmix";
  if (id === "chroma" || id === "magenta-protect") return "chroma";
  if (id === "alpha") return "alpha";
  return !settings.enabled ? "alpha" : settings.mode === "unmix" ? "unmix" : "chroma";
}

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
  /** The preset the automatic choice equals. */
  preset: Preset;
  settings: Settings;
  /** What was chosen, e.g. "半透明 · 保真". */
  label: string;
  /** Why, and what to pick instead when it does not suit the clip. */
  reason: string;
}

/**
 * What 自动 uses for a detected screen. Green and blue follow the chosen effect (保真, 干净 or
 * 硬边); magenta and yellow always use the chroma keyer, because unmixing them would also thin
 * out purple and orange costumes; a transparent source keeps its alpha.
 */
export function resolveAuto(screen: Clip["screen"], auto: AutoId = "auto"): AutoChoice {
  const byId = (id: string) => presets.find(p => p.id === id)!;
  const rgb = parseHex(screen);
  if (!rgb) {
    return { preset: byId("alpha"), settings: byId("alpha").settings, label: "不去背景",
      reason: "没有检测到统一的背景色（透明底，或背景不是纯色），只保留原有透明度。要去背景请用「从画面取色」，或换一种抠图方式。" };
  }
  const color = asHex(rgb);
  const pick = (id: string, label: string, reason: string) =>
    ({ preset: byId(id), settings: settingsForPreset(byId(id), color), label, reason });
  const kind = screenKind(color);
  if (kind === "green" || kind === "blue") {
    const where = kind === "green" ? "背景是绿色" : "背景是蓝色";
    if (auto === "auto-hard") {
      return pick("chroma", "色键", where + "，按「硬边」用色键：轮廓清晰不发虚，适合像素图；纱、烟会变实或被抠掉。");
    }
    if (auto === "auto-clean") {
      return pick("unmix-clean", "半透明 · 干净", where + "，纱、烟、发丝保留半透明，主体旁的半透明边缘压成暗灰。抠像素图、序列帧请选「硬边」。");
    }
    return pick("unmix", "半透明 · 保真", where + "，纱、烟、发丝保留半透明并保留原本颜色。抠像素图、序列帧请选「硬边」。");
  }
  if (kind === "magenta") {
    return pick("magenta-protect", "色键 · 保紫", "背景是洋红色，固定用色键并保护紫色，披风、描边不会被误抠；效果选项只影响绿底、蓝底。");
  }
  if (kind === "yellow") return pick("chroma", "色键", "背景是黄色，固定用色键，橙色、金色部分不会变半透明；效果选项只影响绿底、蓝底。");
  // Grey, red or orange backdrops: the plain chroma keyer tuned to that colour.
  return pick("chroma", "色键", "背景不是常见的绿、蓝、洋红或黄色，按当前背景色做色键。");
}

function suggestedSettings(clip: Clip) {
  const suggested = clip.suggested ? presets.find(p => p.id === canonicalPreset(clip.suggested!)) : undefined;
  return suggested && normalize(settingsForPreset(suggested, clip.screen), defaults(clip.screen));
}

/** Demos start from their catalog suggestion; anything the user brings starts on 自动. */
export function initialRecipe(clip: Clip, auto: AutoId = "auto"): Recipe {
  const shared = suggestedSettings(clip);
  return shared ? { shared, overrides: {}, preset: canonicalPreset(clip.suggested!) }
    : { shared: resolveAuto(clip.screen, auto).settings, overrides: {}, preset: auto };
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
  if (isAuto(preset.id)) return screen === undefined ? preset.settings : resolveAuto(screen, preset.id).settings;
  const c = parseHex(screen), p = parseHex(preset.settings.color);
  // Unmixing works on any saturated screen colour, so these always follow the screen.
  if ((preset.id === "unmix" || preset.id === "unmix-clean") && c) return { ...preset.settings, color: asHex(c) };
  // 色键 takes the defaults of the detected colour (what 绿幕, 黄幕 and 洋红 · 宽 used to be).
  if (preset.id === "chroma" && c) return defaults(asHex(c));
  // 保紫 is offered on every magenta-family screen (see effectsFor), so it keys that screen too.
  if (preset.id === "magenta-protect" && c && screenKind(screen) === "magenta") return { ...preset.settings, color: asHex(c) };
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
    recipe: { shared, overrides, ...(file.preset ? { preset: canonicalPreset(file.preset) } : {}) },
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
    result[id] = { shared, overrides, ...(typeof row.preset === "string" ? { preset: canonicalPreset(row.preset) } : {}) };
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
