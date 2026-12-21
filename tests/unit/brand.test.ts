import { describe, expect, it } from "vitest";
import {
  DOCK_SLOT,
  FULL_CART_SHELL,
  FULL_LASER_LINE,
  FULL_MATTE_BASE,
  GLYPHS,
  MARK_H,
  MARK_W,
  MICRO_CART_SHELL,
  MICRO_LASER_LINE,
  MICRO_MATTE_BASE,
  wordmark,
} from "../../src/components/brand";
import { inkBounds, pixelRects } from "../../src/components/pixel";

function assertGrid(grid: string[], width: number, height: number) {
  expect(grid).toHaveLength(height);
  for (const row of grid) expect(row).toHaveLength(width);
}

describe("SG-02 Null Matte pixel grids", () => {
  it("keeps integer dimensions for micro-cartridge, full cartridge, and dock slot", () => {
    assertGrid(MICRO_CART_SHELL, MARK_W, MARK_H);
    expect([MARK_W, MARK_H]).toEqual([20, 18]);
    assertGrid(MICRO_MATTE_BASE, 12, 7);
    assertGrid(MICRO_LASER_LINE, 12, 7);
    assertGrid(FULL_CART_SHELL, 32, 32);
    assertGrid(FULL_MATTE_BASE, 16, 9);
    assertGrid(FULL_LASER_LINE, 16, 9);
    assertGrid(DOCK_SLOT, 36, 8);
  });

  it("lays out the 7-row pixel wordmark for null matte", () => {
    for (const glyph of Object.values(GLYPHS)) {
      expect(glyph).toHaveLength(7);
      const w = glyph[0].length;
      for (const row of glyph) expect(row).toHaveLength(w);
    }
    const letters = wordmark("null matte");
    expect(letters).toHaveLength(10);
    for (let i = 1; i < letters.length; i++) {
      expect(letters[i].x).toBeGreaterThan(letters[i - 1].x);
    }
  });

  it("merges adjacent same-colored pixel runs and ignores transparent cells", () => {
    const rects = pixelRects(["..##", "..##", ".#.."], { "#": "#22d3ee" });
    expect(rects).toEqual([
      { x: 2, y: 0, w: 2, h: 2, fill: "#22d3ee" },
      { x: 1, y: 2, w: 1, h: 1, fill: "#22d3ee" },
    ]);
    expect(inkBounds(["..##", "..##", ".#.."])).toEqual({ top: 0, left: 1, w: 3, h: 3 });
  });
});
