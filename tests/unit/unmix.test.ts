import { describe, expect, test } from "vitest";
import { defaults, estimateBorder, keyFrame } from "../../src/engine/key.js";
import {
  exportRecipe, importRecipe, initialRecipe, parseRecipe, presetState, presets, readStoredPresets,
  readStoredRecipes, resolveAuto,
} from "../../src/engine/recipes";
import type { Clip, Raster, Settings } from "../../src/engine/types";

type RGB = [number, number, number];
interface Layer { rgb: RGB; alpha: number }

/**
 * A foreground with known coverage composited over a screen: C = a*F + (1-a)*B, rounded to
 * bytes, so the keyer's alpha and colour can be checked exactly. Screen noise is mostly in
 * brightness (±4 on all channels) with ±1 per channel, like a clean render or a studio plate.
 */
function composite(width: number, height: number, screen: (x: number, y: number) => RGB,
  paint: (x: number, y: number) => Layer | null) {
  const data = new Uint8ClampedArray(width * height * 4), truth: (Layer | null)[] = [];
  let seed = 11;
  const noise = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % (2 * n + 1)) - n;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const shade = noise(4), bg = screen(x, y).map(v => v + shade + noise(1)), fg = paint(x, y);
    const a = fg?.alpha ?? 0;
    data.set([...bg.map((v, c) => a * (fg?.rgb[c] ?? 0) + (1 - a) * v), 255], (y * width + x) * 4);
    truth.push(fg);
  }
  return { raster: { width, height, data } as Raster, truth };
}

const inside = (x: number, y: number, x0: number, y0: number, w: number, h: number, margin = 0) =>
  x >= x0 + margin && x < x0 + w - margin && y >= y0 + margin && y < y0 + h - margin;

const W = 128, H = 128;
const SMOKE: RGB = [230, 230, 230], VEIL: RGB = [170, 90, 210];
const BLOCKS: [string, RGB, number][] = [
  ["yellow", [240, 220, 30], 8], ["gold", [212, 175, 55], 30], ["cyan", [40, 220, 230], 52], ["white", [245, 245, 245], 74],
];

/** Smoke and a coloured veil at 40 %, opaque blocks, white hair and a yellow glow. */
function scene(screen: (x: number, y: number) => RGB) {
  return composite(W, H, screen, (x, y) => {
    if (inside(x, y, 8, 8, 30, 30)) return { rgb: SMOKE, alpha: 0.4 };
    if (inside(x, y, 50, 8, 30, 30)) return { rgb: VEIL, alpha: 0.4 };
    for (const [, rgb, x0] of BLOCKS) if (inside(x, y, x0, 60, 14, 14)) return { rgb, alpha: 1 };
    // 1 px hair with anti-aliased sides, well away from the blocks.
    if (y >= 10 && y < 50 && x === 104) return { rgb: [250, 250, 245], alpha: 0.7 };
    if (y >= 10 && y < 50 && (x === 103 || x === 105)) return { rgb: [250, 250, 245], alpha: 0.25 };
    const r = Math.hypot(x - 100, y - 100);
    if (r < 14) return { rgb: [255, 200, 40], alpha: 0.8 * (1 - r / 14) };
    return null;
  });
}

// Darker at the top, brighter at the bottom, like an unevenly lit green screen.
const greenGradient = (_x: number, y: number): RGB => [18, 180 + 32 * y / (H - 1), 28];

function key(raster: Raster, patch: Partial<Settings> = {}) {
  const color = estimateBorder(raster)!;
  return keyFrame(raster, { ...defaults(color), mode: "unmix", ...patch }).data;
}
const px = (out: Uint8ClampedArray, x: number, y: number, width = W) => {
  const i = (y * width + x) * 4;
  return [out[i], out[i + 1], out[i + 2], out[i + 3] / 255];
};

describe("unmix keying on a gradient green screen", () => {
  const { raster, truth } = scene(greenGradient);
  const out = key(raster);

  test("clears the whole screen, including the darker top band", () => {
    let bg = 0, clear = 0;
    truth.forEach((t, i) => { if (!t) { bg++; if (out[i * 4 + 3] <= 1) clear++; } });
    expect(clear / bg).toBeGreaterThanOrEqual(0.995);
    // One screen colour for the whole frame leaves the darker top band visible.
    const flat = key(raster, { screenRadius: 0 });
    let topLeft = 0;
    for (let y = 0; y < 6; y++) for (let x = 0; x < W; x++) if (flat[(y * W + x) * 4 + 3] > 1) topLeft++;
    expect(topLeft).toBeGreaterThan(W * 3);
  });

  test("keeps grey smoke at its true coverage and colour", () => {
    const error = [0, 0, 0], bias = [0, 0, 0];
    let count = 0;
    for (let y = 10; y < 36; y++) for (let x = 10; x < 36; x++) {
      const [r, g, b, a] = px(out, x, y);
      expect(Math.abs(a - 0.4)).toBeLessThanOrEqual(0.05);
      // Screen noise under 40 % smoke is amplified 1.5x in the unmixed colour, so single pixels
      // may be off by a few levels more than the average.
      [r, g, b].forEach((v, c) => {
        expect(Math.abs(v - SMOKE[c])).toBeLessThanOrEqual(16);
        error[c] += Math.abs(v - SMOKE[c]);
        bias[c] += v - SMOKE[c];
      });
      count++;
    }
    // No colour cast on average; the spread is the screen noise itself.
    for (const e of bias) expect(Math.abs(e / count)).toBeLessThanOrEqual(1.5);
    for (const e of error) expect(e / count).toBeLessThanOrEqual(5);
  });

  test("keeps a coloured veil see-through and free of green", () => {
    // Colour difference cannot tell how much of a purple veil is purple, so it reads denser than
    // its true 40 %; it must still be see-through, and recompose to the input over the screen.
    for (let y = 10; y < 36; y++) for (let x = 52; x < 78; x++) {
      const [r, g, b, a] = px(out, x, y);
      expect(a).toBeGreaterThan(0.3);
      expect(a).toBeLessThan(0.9);
      expect(g).toBeLessThanOrEqual(Math.max(r, b));
      const i = (y * W + x) * 4, bg = greenGradient(x, y);
      [r, g, b].forEach((v, c) => expect(Math.abs(a * v + (1 - a) * bg[c] - raster.data[i + c])).toBeLessThanOrEqual(8));
    }
  });

  test("leaves opaque yellow, gold, cyan and white untouched", () => {
    for (const [, rgb, x0] of BLOCKS) {
      for (let y = 61; y < 73; y++) for (let x = x0 + 1; x < x0 + 13; x++) {
        const [r, g, b, a] = px(out, x, y);
        expect(a).toBe(1);
        [r, g, b].forEach((v, c) => expect(Math.abs(v - rgb[c])).toBeLessThanOrEqual(2));
      }
    }
  });

  test("hair keeps its coverage without a green cast", () => {
    for (let y = 12; y < 48; y++) {
      expect(px(out, 104, y)[3]).toBeGreaterThan(0.6);
      for (let x = 102; x <= 106; x++) {
        const [r, g, b, a] = px(out, x, y);
        if (a > 0.1) expect(g).toBeLessThanOrEqual(Math.max(r, b) + 3);
      }
    }
  });

  test("coverage error stays small over the whole frame", () => {
    let error = 0, count = 0;
    truth.forEach((t, i) => {
      if (t?.rgb === VEIL) return;
      error += Math.abs(out[i * 4 + 3] / 255 - (t?.alpha ?? 0));
      count++;
    });
    expect(error / count).toBeLessThan(0.02);
  });

  test("edge erosion shrinks opaque shapes by the chosen width", () => {
    const eroded = key(raster, { grow: -2 });
    const span = (data: Uint8ClampedArray) => {
      const xs: number[] = [];
      for (let x = 0; x < W; x++) if (data[(66 * W + x) * 4 + 3] > 127 && x >= 26 && x < 48) xs.push(x);
      return [Math.min(...xs), Math.max(...xs)];
    };
    const [l0, r0] = span(out), [l1, r1] = span(eroded);
    expect([l1 - l0, r0 - r1]).toEqual([2, 2]);
  });

  test("growing or feathering the edge gives revealed pixels the colour around them, not a dark rim", () => {
    for (const patch of [{ feather: 2 }, { grow: 2 }]) {
      const keyed = key(raster, patch);
      let checked = 0;
      for (let y = 4; y < 40; y++) for (let x = 4; x < 40; x++) {
        const [r, g, b, a] = px(keyed, x, y);
        // Beside the smoke's left and top edges, away from corners where the veil and the
        // blocks blend in, the only visible content nearby is the smoke itself.
        const beside = (x < 8 && y >= 12 && y < 34) || (y < 8 && x >= 12 && x < 28);
        if (a > 0 && beside) { expect(Math.min(r, g, b)).toBeGreaterThan(190); checked++; }
      }
      expect(checked).toBeGreaterThan(40);
    }
  });

  test("respects transparent source pixels", () => {
    const copy = new Uint8ClampedArray(raster.data);
    const i = (66 * W + 80) * 4;
    copy[i + 3] = 0;
    expect(key({ ...raster, data: copy })[i + 3]).toBe(0);
  });
});

describe("unmix keying on other screens", () => {
  const simple = (screen: RGB, costume?: RGB) => composite(64, 48, () => screen, (x, y) => {
    if (inside(x, y, 6, 6, 20, 20)) return { rgb: SMOKE, alpha: 0.4 };
    if (inside(x, y, 34, 6, 20, 20)) return { rgb: [240, 220, 30], alpha: 1 };
    if (costume && inside(x, y, 20, 30, 20, 12)) return { rgb: costume, alpha: 1 };
    return null;
  });
  const check = (screen: RGB) => {
    const { raster, truth } = simple(screen);
    const out = key(raster);
    truth.forEach((t, i) => { if (!t) expect(out[i * 4 + 3]).toBeLessThanOrEqual(1); });
    expect(Math.abs(px(out, 15, 15, 64)[3] - 0.4)).toBeLessThanOrEqual(0.05);
    return out;
  };

  test("blue screen", () => {
    const out = check([20, 60, 220]);
    expect(px(out, 44, 16, 64)[3]).toBe(1);
  });

  test("magenta screen thins purple costumes, which is why 自动 keeps chroma there", () => {
    check([230, 3, 187]);
    const { raster } = simple([230, 3, 187], [145, 29, 150]);
    expect(px(key(raster), 30, 36, 64)[3]).toBeLessThan(0.9);
    expect(px(keyFrame(raster, { ...presets.find(p => p.id === "magenta-protect")!.settings }).data, 30, 36, 64)[3]).toBe(1);
  });
});

describe("自动 picks by screen colour", () => {
  test.each([
    ["#04ed0d", "unmix", "unmix", "半透明 · 绿幕"],
    ["#1f4cff", "unmix", "unmix", "半透明 · 蓝幕"],
    ["#e603bb", "magenta-protect", "chroma", "洋红 · 保紫"],
    ["#f4ef00", "yellow", "chroma", "黄幕"],
    [null, "alpha", "chroma", "保留透明"],
    ["#e03010", undefined, "chroma", "色键"],
    // The darkest screen suggestedScreen still accepts.
    ["#063f08", "unmix", "unmix", "半透明 · 绿幕"],
  ])("%s", (screen, preset, mode, label) => {
    const auto = resolveAuto(screen);
    expect([auto.preset?.id, auto.settings.mode, auto.label]).toEqual([preset, mode, label]);
    if (screen && preset !== "alpha") expect(auto.settings.color).toBe(screen);
  });

  test("硬边场景的自动 keeps chroma on green and blue", () => {
    expect(resolveAuto("#04ed0d", true)).toMatchObject({ preset: { id: "green" }, label: "绿幕（色键）", settings: { mode: "chroma", color: "#04ed0d" } });
    const blue = resolveAuto("#1f4cff", true);
    expect(blue).toMatchObject({ label: "蓝幕（色键）", settings: { mode: "chroma" } });
    // The chroma defaults for a blue key do remove a blue screen and keep a yellow costume.
    const keyed = keyFrame({ width: 2, height: 1, data: new Uint8ClampedArray([31, 76, 255, 255, 240, 220, 30, 255]) }, blue.settings).data;
    expect([keyed[3], keyed[7]]).toEqual([0, 255]);
    expect(resolveAuto("#e603bb", true).preset?.id).toBe("magenta-protect");
    expect(resolveAuto(null, true).preset?.id).toBe("alpha");
  });

  const clip = (screen: string | null, suggested?: string): Clip => ({
    id: "c", name: "c", width: 1, height: 1, loop: true, screen, suggested,
    frames: [{ name: "a.png", hash: "h0", durationMs: 100, blob: new Blob() }],
  });

  test("imports start on 自动, demos on their suggestion", () => {
    expect(initialRecipe(clip("#04ed0d"))).toMatchObject({ preset: "auto", shared: { mode: "unmix", color: "#04ed0d" } });
    expect(initialRecipe(clip("#e603bb", "magenta-protect"))).toMatchObject({ preset: "magenta-protect", shared: { mode: "chroma" } });
    expect(initialRecipe(clip("#04ed0d"), "auto-hard")).toMatchObject({ preset: "auto-hard", shared: { mode: "chroma", hue: 27 } });
    expect(initialRecipe(clip("#e603bb", "magenta-protect"), "auto-hard").preset).toBe("magenta-protect");
  });

  test("the card the user chose stays lit when 自动 picked the same values", () => {
    const shared = resolveAuto("#04ed0d").settings;
    expect(presetState(shared, "#04ed0d", "auto", []).id).toBe("auto");
    expect(presetState(shared, "#04ed0d", "unmix", []).id).toBe("unmix");
    expect(presetState({ ...shared, tolerance: 6 }, "#04ed0d", "auto", [])).toMatchObject({ id: "auto", adjusted: true });
    const hard = resolveAuto("#04ed0d", true).settings;
    expect(presetState(hard, "#04ed0d", "auto-hard", []).id).toBe("auto-hard");
    expect(presetState(hard, "#04ed0d", "green", []).id).toBe("green");
    expect(presetState(hard, "#04ed0d", undefined, []).id).toBe("green");
  });

  test("自动 is not lit for values the user reached through another card", () => {
    const protect = resolveAuto("#e603bb").settings;
    expect(presetState(protect, "#e603bb", undefined, []).id).toBe("magenta-protect");
    expect(presetState(resolveAuto(null).settings, null, "green", []).id).toBe("alpha");
  });

  test("保留半透明 follows any detected screen colour", () => {
    const unmix = presets.find(p => p.id === "unmix")!;
    expect(presetState({ ...unmix.settings, color: "#e03010" }, "#e03010", "unmix", []).id).toBe("unmix");
  });
});

describe("recipes across versions", () => {
  const clip: Clip = {
    id: "c", name: "c", width: 1, height: 1, loop: true, screen: "#04ed0d",
    frames: [{ name: "a.png", hash: "h0", durationMs: 100, blob: new Blob() }],
  };
  // Settings as saved before the unmix mode existed.
  const old: Partial<Settings> = { ...defaults("#04ed0d") };
  for (const key of ["mode", "tolerance", "solid", "balance", "screenRadius"] as const) delete old[key];

  test("a recipe from before the unmix mode still keys with chroma", () => {
    const file = parseRecipe({ schema: "muxian.recipe/1", settings: { ...old, hue: 30 }, overrides: [] });
    expect(importRecipe(clip, file).recipe.shared).toMatchObject({ mode: "chroma", hue: 30, tolerance: 2.5 });
  });

  test("keys an old recipe leaves out are filled as before, and a bad mode means chroma", () => {
    const magenta = { ...clip, screen: "#e603bb" };
    const partial = parseRecipe({ schema: "muxian.recipe/1", settings: { color: "#e603bb", enabled: true }, overrides: [] });
    expect(importRecipe(magenta, partial).recipe.shared).toMatchObject({ mode: "chroma", hue: 24, sat: 66 });
    const typo = parseRecipe({ schema: "muxian.recipe/1", settings: { mode: "Chroma" }, overrides: [] });
    expect(importRecipe(clip, typo).recipe.shared.mode).toBe("chroma");
  });

  test("unmix settings survive export and import", () => {
    const shared = { ...resolveAuto("#04ed0d").settings, tolerance: 4.5, grow: -2 };
    const json = JSON.parse(JSON.stringify(exportRecipe(clip, { shared, overrides: {}, preset: "unmix" }, 0)));
    expect(json).toMatchObject({ settings: { mode: "unmix" }, preset: "unmix" });
    expect(importRecipe(clip, parseRecipe(json)).recipe).toEqual({ shared, overrides: {}, preset: "unmix" });
  });

  test("stored recipes and presets are completed and cleaned when read", () => {
    const recipes = readStoredRecipes({ c: { shared: old, overrides: { 2: { hue: 40 }, x: {} }, preset: "green" }, bad: 3 });
    expect(Object.keys(recipes)).toEqual(["c"]);
    expect(recipes.c.shared).toEqual(defaults("#04ed0d"));
    expect(recipes.c.overrides).toEqual({ 2: { ...defaults("#04ed0d"), hue: 40 } });
    expect(recipes.c.preset).toBe("green");
    const stored = readStoredPresets([{ id: "custom-1", title: "我的", settings: old }, { id: 1 }]);
    expect(stored).toEqual([{ id: "custom-1", title: "我的", detail: "我保存的预设。", settings: defaults("#04ed0d") }]);
  });
});
