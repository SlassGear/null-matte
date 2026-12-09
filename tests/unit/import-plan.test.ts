import { describe, expect, test } from "vitest";
import { planImport, roundedDurations, type Picked } from "../../src/engine/import-plan";
import { defaults } from "../../src/engine/key.js";
import { presets, presetState, sameScreen, settingsForPreset } from "../../src/engine/recipes";

const png = (path: string): Picked => ({ path, file: new File([new Uint8Array([137, 80, 78, 71])], path.split("/").pop()!) });
const json = (path: string, value: unknown): Picked =>
  ({ path, file: new File([JSON.stringify(value)], path.split("/").pop()!, { type: "application/json" }) });
const names = (files: File[]) => files.map(f => f.name);

describe("import plan", () => {
  test("H3 source.json orders frames and supplies 1/24 s timing and loop", async () => {
    const plan = await planImport([
      png("source/00001.png"), png("source/00000.png"),
      json("source/source.json", { label: "Knight / E", provenance: { loop: false },
        frames: [{ path: "source/00000.png", duration: "1/24" }, { path: "source/00001.png", duration: "1/24" }] }),
    ], false);
    expect(plan.blocking).toBeUndefined();
    expect(plan.kind).toBe("images");
    expect(names(plan.media)).toEqual(["00000.png", "00001.png"]);
    expect(plan.options).toEqual({ durationMs: [42, 41], loop: false, name: "Knight / E" });
    expect(plan.manifest).toMatchObject({ name: "source.json", fps: 24, loop: false });
    expect(plan.needsFps).toBe(false);
  });

  test("animation.json (duration_ms) and raw.json (fps) are frame manifests too", async () => {
    const animation = await planImport([
      png("pixel/frames/00001.png"), png("pixel/frames/00000.png"),
      json("pixel/animation.json", { version: 1, size: [4, 4], loop: true,
        frames: [{ path: "frames/00001.png", duration_ms: 64 }, { path: "frames/00000.png", duration_ms: 80 }] }),
    ], false);
    expect(names(animation.media)).toEqual(["00001.png", "00000.png"]);
    expect(animation.options.durationMs).toEqual([64, 80]);
    expect(animation.options.name).toBe("pixel · frames");

    const raw = await planImport([
      png("00000.png"), png("00001.png"), png("00002.png"),
      json("raw.json", { schema_version: 1, fps: 12, frames: [0, 1, 2].map(i => ({ path: `raw/0000${i}.png`, index: i })) }),
    ], false);
    expect(raw.options.durationMs).toEqual([83, 84, 83]);
    expect(raw.manifest?.name).toBe("raw.json");
  });

  test("unknown JSON and other files are skipped with a reason instead of failing", async () => {
    const plan = await planImport([
      png("a.png"), png("b.png"),
      json("meta.json", { hello: 1 }),
      { path: "notes.txt", file: new File(["x"], "notes.txt") },
      { path: ".DS_Store", file: new File(["x"], ".DS_Store") },
      { path: "folder", file: new File([], "folder") },
      { path: "clip.mp4", file: new File(["x"], "clip.mp4") },
    ], false);
    expect(plan.blocking).toBeUndefined();
    expect(plan.needsFps).toBe(true);
    expect(plan.ignored.map(i => i.reason)).toEqual([
      "不是配方或帧清单，已跳过", "不支持的格式", "系统文件", "空文件或文件夹", "视频请先导出为 PNG 序列",
    ]);
  });

  test("images the manifest does not list (atlas, previews) are left out with a reason", async () => {
    const plan = await planImport([
      png("pixel/atlas.png"), png("pixel/preview.webp"), png("pixel/frames/00001.png"), png("pixel/frames/00000.png"),
      json("pixel/animation.json", { frames: [{ path: "frames/00000.png", duration_ms: 50 }, { path: "frames/00001.png", duration_ms: 50 }] }),
      json("pixel/report.json", { frames: [{ path: "nowhere.png" }] }),
    ], false);
    expect(names(plan.media)).toEqual(["00000.png", "00001.png"]);
    expect(plan.options.durationMs).toEqual([50, 50]);
    expect(plan.options.name).toBe("pixel · frames");
    expect(plan.ignored).toEqual([
      { name: "pixel/atlas.png", reason: "不在 animation.json 中" },
      { name: "pixel/preview.webp", reason: "不在 animation.json 中" },
      { name: "pixel/report.json", reason: "已按 animation.json 导入" },
    ]);
  });

  test("without a usable manifest, frames go in name order", async () => {
    const plan = await planImport([
      png("b.png"), png("a.png"), json("other.json", { frames: [{ path: "x.png" }] }),
    ], false);
    expect(names(plan.media)).toEqual(["a.png", "b.png"]);
    expect(plan.needsFps).toBe(true);
    expect(plan.ignored).toEqual([{ name: "other.json", reason: "列出的帧不在所选图片中" }]);
  });

  test("recipes: one at a time, and only with a clip or media", async () => {
    const recipe = (path: string) => json(path, { schema: "muxian.recipe/1", settings: { hue: 20 } });
    expect((await planImport([recipe("a.json"), recipe("b.json")], true)).blocking).toMatch("一次只能应用一份配方");
    expect((await planImport([recipe("a.json")], false)).blocking).toMatch("配方需要配合素材使用");
    const ok = await planImport([recipe("a.json")], true);
    expect(ok.blocking).toBeUndefined();
    expect(ok.recipe?.data.settings).toEqual({ hue: 20 });
  });

  test("ZIP stays alone", async () => {
    const zip: Picked = { path: "seq.zip", file: new File(["PK"], "seq.zip") };
    expect((await planImport([zip, png("a.png")], false)).blocking).toMatch("序列 ZIP（seq.zip）请单独导入");
    const alone = await planImport([zip], false);
    expect(alone).toMatchObject({ kind: "zip", needsFps: true });
  });

  test("a single GIF or WebP is an animation with its own timing; several GIFs are frames; APNG is skipped", async () => {
    for (const name of ["walk.gif", "walk.webp"]) {
      expect(await planImport([png(name)], false)).toMatchObject({ kind: "animated", needsFps: false });
    }
    const frames = await planImport([png("b.gif"), png("a.gif")], false);
    expect(frames).toMatchObject({ kind: "images", needsFps: true });
    expect(names(frames.media)).toEqual(["a.gif", "b.gif"]);
    const apng = await planImport([png("a.png"), png("clip.apng")], false);
    expect(apng.ignored).toEqual([{ name: "clip.apng", reason: "APNG 请先转成动画 WebP、GIF 或 PNG 序列" }]);
  });

  test("durations round on the running clock", () => {
    expect(roundedDurations(Array(24).fill(1 / 24)).reduce((a, b) => a + b, 0)).toBe(1000);
  });
});

describe("preset state", () => {
  const protect = presets.find(p => p.id === "magenta-protect")!;
  test("highlights the matching preset, then marks it adjusted", () => {
    const values = settingsForPreset(protect, "#e800bf");
    expect(presetState(values, "#e800bf", "magenta-protect", [])).toEqual({ id: "magenta-protect", adjusted: false });
    const tuned = presetState({ ...values, black: 3 }, "#e800bf", "magenta-protect", []);
    expect(tuned).toMatchObject({ id: "magenta-protect", adjusted: true });
    expect(tuned.base?.black).toBe(0);
  });
  test("imports keep the generic values, which read as the wide magenta preset", () => {
    expect(presetState(defaults("#e800bf"), "#e800bf", undefined, []).id).toBe("magenta");
  });
  test("bright magenta #fe04f9 matches the magenta presets and keeps its own colour", () => {
    expect(presetState(defaults("#fe04f9"), "#fe04f9", undefined, []).id).toBe("magenta");
    expect(settingsForPreset(protect, "#fe04f9")).toMatchObject({ color: "#fe04f9", hue: 14 });
  });
  test("other backdrops do not borrow a preset's colour", () => {
    expect(sameScreen([254, 4, 249], [4, 237, 13])).toBe(false); // magenta vs green
    expect(sameScreen([120, 30, 110], [230, 3, 187])).toBe(false); // dark purple, not a screen
    expect(sameScreen([200, 120, 190], [230, 3, 187])).toBe(false); // washed-out pink
  });
});
