import { describe, expect, it } from "vitest";
import { inkBounds, pixelRects } from "../../src/components/pixel";

describe("SG-02 Null Matte pixel grids", () => {
  it("merges adjacent same-colored pixel runs and ignores transparent cells", () => {
    const rects = pixelRects(["..##", "..##", ".#.."], { "#": "#22d3ee" });
    expect(rects).toEqual([
      { x: 2, y: 0, w: 2, h: 2, fill: "#22d3ee" },
      { x: 1, y: 2, w: 1, h: 1, fill: "#22d3ee" },
    ]);
    expect(inkBounds(["..##", "..##", ".#.."])).toEqual({ top: 0, left: 1, w: 3, h: 3 });
  });
});
