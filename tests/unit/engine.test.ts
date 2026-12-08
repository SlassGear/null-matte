import { decode } from "fast-png";
import { describe, expect, test } from "vitest";
import { defaults, keyFrame } from "../../src/engine/key.js";
import { pngBytes, suggestedScreen } from "../../src/engine/media";
import { exportRecipe, importRecipe, initialRecipe, parseRecipe, presets } from "../../src/engine/recipes";
import { scaleRaster } from "../../src/engine/raster";
import { openSequence, sequenceWriter } from "../../src/engine/sequence";
import { findFrame, offsets, uniformDurations } from "../../src/engine/timeline";
import type { Clip, Raster } from "../../src/engine/types";

const raster = (width: number, height: number, data: number[]): Raster =>
  ({ width, height, data: new Uint8ClampedArray(data) });

describe("native color key", () => {
  test("removes the screen and preserves a neutral opaque source pixel", () => {
    const result = keyFrame(raster(2, 1, [230, 3, 187, 255, 153, 144, 122, 255]), defaults("#e603bb"));
    expect([...result.data]).toEqual([0, 0, 0, 0, 153, 144, 122, 255]);
    expect(result.transparent).toBe(1);
  });

  test("passes through straight alpha and writes it to PNG", () => {
    const original = raster(1, 1, [30, 70, 110, 81]);
    const result = keyFrame(original, defaults(null));
    expect([...result.data]).toEqual([...original.data]);
    expect([...decode(pngBytes({ ...original, data: result.data })).data]).toEqual([...original.data]);
  });

  test("uses a consistent chroma border, not opaque gray or transparent edges", () => {
    expect(suggestedScreen(raster(2, 1, [230, 3, 187, 255, 230, 3, 187, 255]))).toBe("#e603bb");
    expect(suggestedScreen(raster(1, 1, [90, 91, 90, 255]))).toBeNull();
    expect(suggestedScreen(raster(1, 1, [230, 3, 187, 0]))).toBeNull();
    const protect = presets.find(p => p.id === "magenta-protect")!;
    expect(protect.settings).toMatchObject({ hue: 14, sat: 82, value: 66, soft: 12, spill: 40 });
    // Deep saturated purple cape shading (#911d96, S=80.7% V=58.8% hgap=13.9°) must stay opaque while #e603bb keys out.
    const keyed = keyFrame(raster(2, 1, [230, 3, 187, 255, 145, 29, 150, 255]), protect.settings);
    expect([keyed.data[3], keyed.data[7]]).toEqual([0, 255]);
  });
});

describe("post-key geometry", () => {
  test("BOX averages premultiplied color while nearest samples a source pixel", () => {
    const src = raster(2, 1, [255, 0, 0, 255, 0, 0, 255, 0]);
    const target = { width: 1, height: 1, hardAlpha: false };
    expect([...scaleRaster(src, { ...target, filter: "box" }).data]).toEqual([255, 0, 0, 128]);
    expect([...scaleRaster(src, { ...target, filter: "nearest" }).data]).toEqual([0, 0, 0, 0]);
  });

  test("both methods fit a tall silhouette into the same transparent canvas", () => {
    const src = raster(1, 2, [30, 20, 100, 255, 20, 30, 100, 255]);
    for (const filter of ["box", "nearest"] as const) {
      const frame = scaleRaster(src, { width: 4, height: 4, filter, hardAlpha: true });
      expect([...frame.data.filter((_, i) => i % 4 === 3)]).toEqual([
        0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0,
      ]);
    }
  });
});

const clip: Clip = { id: "test", name: "测试", width: 1, height: 1, loop: true, screen: "#e603bb",
  frames: ["a", "b"].map(hash => ({ hash, name: hash, durationMs: 42, blob: new Blob() })) };

test("old recipe imports identify frames by hash instead of applying to a mismatched frame", () => {
  const recipe = initialRecipe(clip);
  recipe.overrides[1] = { ...recipe.shared, hue: 11 };
  const file = parseRecipe(exportRecipe(clip, recipe, 1));
  const different = { ...clip, frames: [...clip.frames].reverse() };
  expect(importRecipe(different, file).recipe.overrides[0].hue).toBe(11);
  expect(importRecipe({ ...clip, frames: [clip.frames[0]] }, file).skipped).toBe(1);
  expect(() => parseRecipe({ schema: "unknown" })).toThrow("配方");
});

test("PNG ZIP round-trip preserves geometry, order and unequal frame times", async () => {
  const png = pngBytes(raster(1, 1, [1, 100, 245, 119]));
  const zip = sequenceWriter([1, 1], false);
  zip.push(png, 41);
  zip.push(png, 42);
  const result = openSequence(new Uint8Array(await zip.finish().arrayBuffer()), 30);
  expect(result.size).toEqual([1, 1]);
  expect(result.loop).toBe(false);
  expect(result.items.map(i => i.durationMs)).toEqual([41, 42]);
  expect([...new Uint8Array(await result.items[1].blob.arrayBuffer())]).toEqual([...png]);
});

test("24 fps sequence uses cumulative millisecond boundaries", () => {
  const pts = offsets(uniformDurations(56, 24));
  expect(pts.at(-1)).toBe(2333);
  expect(pts.slice(0, 5)).toEqual([0, 42, 83, 125, 167]);
  expect(findFrame(pts, 82)).toBe(1);
  expect(findFrame(pts, 83)).toBe(2);
});
