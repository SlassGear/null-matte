import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { describe, expect, test } from "vitest";
import { defaults, keyFrame } from "../../src/engine/key.js";
import { presets } from "../../src/engine/recipes";
import type { Raster, Settings } from "../../src/engine/types";

// A deterministic scene that exercises every chroma stage: screen, near-screen edges,
// a character-like block, soft gradients and straight alpha.
function scene(screen: [number, number, number]): Raster {
  const width = 64, height = 48, data = new Uint8ClampedArray(width * height * 4);
  let seed = 7;
  const noise = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % 9) - 4;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    let rgb: number[] = screen.map(v => v + noise());
    if (x > 16 && x < 44 && y > 10 && y < 38) rgb = [150 + x, 60 + y, 160 - x];
    else if (x > 12 && x < 48 && y > 6 && y < 42) {
      const t = 0.5;
      rgb = rgb.map((v, c) => v * (1 - t) + [200, 180, 220][c] * t);
    }
    if (y === 2) rgb = [x * 4, 255 - x * 4, 128];
    data.set([...rgb, x === 63 ? 81 : 255], i);
  }
  return { width, height, data };
}

const hash = (settings: Settings, screen: [number, number, number]) =>
  bytesToHex(sha256(new Uint8Array(keyFrame(scene(screen), settings).data.buffer)));

const preset = (id: string) => presets.find(p => p.id === id)!.settings;

// Pinned before the keyer was split into chroma and unmix stages: chroma output must not move.
const PINNED: [string, Settings, [number, number, number], string][] = [
  ["green defaults", { ...defaults("#04ed0d") }, [4, 237, 13], 
    "928db2ff4af6f180e7162dd07e95f7ef919a1f24e9b1d7bb86a56cdbd686467a"],
  ["magenta protect", { ...preset("magenta-protect") }, [230, 3, 187], 
    "51e0805ca84e73c903345191c16d7e2f0e50a369879c16a291a6a9d874f0ce10"],
  ["magenta wide (色键 · 宽), grow and feather", { ...defaults("#e603bb"), grow: -2, feather: 1 }, [230, 3, 187], 
    "08f604dc4d91148084e7562bbb7e7a6adee7ca5603bacc327a27da44b35075a2"],
  ["green levels and dilation", { ...defaults("#04ed0d"), black: 10, white: 90, gamma: 1.4, grow: 2 }, [4, 237, 13], 
    "d369a7acdb6c6970a40a20fe9364fee77ab00bfc24aacba5767b7d617a548c9b"],
  ["keep alpha", { ...preset("alpha") }, [4, 237, 13], 
    "79e708803354fd280684aebc43a8b694148c9f56cc58d435ef838669cb2dfae9"],
];

describe("chroma key output is pinned", () => {
  test.each(PINNED)("%s", (_name, settings, screen, expected) => {
    expect(hash(settings, screen)).toBe(expected);
  });
});
