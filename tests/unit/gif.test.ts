import { decode } from "fast-png";
import { GifWriter, type FrameOptions, type GifOptions } from "omggif";
import { describe, expect, test } from "vitest";
import { importMedia, rasterFromBlob } from "../../src/engine/media";

// Palette indices: 0 magenta, 1 red, 2 blue, 3 black (used as the transparent index).
const palette = [0xff00ff, 0xff0000, 0x0000ff, 0x000000];
const M = [255, 0, 255, 255], R = [255, 0, 0, 255], B = [0, 0, 255, 255], T = [0, 0, 0, 0];

type GifFrame = { x?: number; y?: number; w?: number; h?: number; px: number[] } & FrameOptions;

function gif(frames: GifFrame[], options: GifOptions = {}) {
  const buf = new Uint8Array(4096);
  const writer = new GifWriter(buf, 2, 2, { palette, ...options });
  for (const { x = 0, y = 0, w = 2, h = 2, px, ...opts } of frames) writer.addFrame(x, y, w, h, px, opts);
  return new File([buf.slice(0, writer.end())], "clip.gif", { type: "image/gif" });
}

async function pixels(blob: Blob) {
  const png = decode(new Uint8Array(await blob.arrayBuffer()));
  return [...png.data];
}

const run = (file: File) => importMedia([file], 24, () => {});

describe("GIF import", () => {
  test("keeps per-frame delays, NETSCAPE loop and treats ≤10 ms delays like browsers (100 ms)", async () => {
    const clip = await run(gif([
      { px: [0, 0, 0, 0], delay: 5 },
      { x: 1, y: 1, w: 1, h: 1, px: [1], delay: 0 },
      { x: 0, y: 0, w: 1, h: 1, px: [2], delay: 1 },
    ], { loop: 0 }));
    expect(clip.frames.map(f => f.durationMs)).toEqual([50, 100, 100]);
    expect(clip.shortDelays).toBe(2);
    expect(clip.loop).toBe(true);
    expect(clip.screen).toBe("#ff00ff");
    expect([clip.width, clip.height]).toEqual([2, 2]);
    // Frames are composited onto the previous canvas (disposal "none").
    expect(await pixels(clip.frames[1].blob)).toEqual([...M, ...M, ...M, ...R]);
    expect(await pixels(clip.frames[2].blob)).toEqual([...B, ...M, ...M, ...R]);
  });

  test("without a NETSCAPE block the GIF plays once; transparent index and disposal 2 leave alpha 0", async () => {
    const clip = await run(gif([
      { px: [2, 2, 2, 2], delay: 10, disposal: 2 },
      { px: [1, 3, 3, 3], delay: 10, transparent: 3 },
    ]));
    expect(clip.loop).toBe(false);
    expect(clip.shortDelays).toBeUndefined();
    expect(await pixels(clip.frames[0].blob)).toEqual([...B, ...B, ...B, ...B]);
    expect(await pixels(clip.frames[1].blob)).toEqual([...R, ...T, ...T, ...T]);
  });

  test("disposal 3 restores the canvas from before the frame", async () => {
    const clip = await run(gif([
      { px: [0, 0, 0, 0], delay: 4, disposal: 1 },
      { x: 0, y: 0, w: 1, h: 1, px: [1], delay: 4, disposal: 3 },
      { x: 1, y: 0, w: 1, h: 1, px: [2], delay: 4, disposal: 1 },
    ], { loop: 0 }));
    expect(await pixels(clip.frames[1].blob)).toEqual([...R, ...M, ...M, ...M]);
    expect(await pixels(clip.frames[2].blob)).toEqual([...M, ...B, ...M, ...M]);
  });

  test("a static GIF decodes as a still frame and keeps the original file", async () => {
    const still = gif([{ px: [1, 3, 0, 2], transparent: 3 }]);
    const raster = await rasterFromBlob(still);
    expect([...raster.data]).toEqual([...R, ...T, ...M, ...B]);
    const clip = await run(still);
    expect(clip.frames).toHaveLength(1);
    expect(clip.frames[0].blob).toBe(still);
    expect(clip.frames[0].durationMs).toBe(42);
  });

  test("static GIFs can form a sequence; animated GIFs must be imported alone", async () => {
    const a = new File([gif([{ px: [0, 0, 0, 0] }])], "a.gif"), b = new File([gif([{ px: [1, 1, 1, 1] }])], "b.gif");
    const clip = await importMedia([b, a], 12, () => {});
    expect(clip.frames.map(f => f.name)).toEqual(["a.gif", "b.gif"]);
    expect(clip.frames.map(f => f.durationMs)).toEqual([83, 84]);
    const animated = new File([gif([{ px: [0, 0, 0, 0] }, { px: [1, 1, 1, 1] }])], "anim.gif");
    await expect(importMedia([a, animated], 12, () => {})).rejects.toThrow("动画 GIF 请作为单个文件导入");
  });

  test("a damaged GIF reports a readable error", async () => {
    const whole = new Uint8Array(await gif([{ px: [0, 0, 0, 0] }, { px: [1, 1, 1, 1] }], { loop: 0 }).arrayBuffer());
    const bad = new File([whole.slice(0, whole.length - 8)], "bad.gif");
    await expect(run(bad)).rejects.toThrow(/GIF/);
  });
});
