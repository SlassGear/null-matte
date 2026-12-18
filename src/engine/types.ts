export type KeyMode = "chroma" | "unmix";

export interface Settings {
  enabled: boolean;
  color: string;
  /** "chroma": HSV window. "unmix": colour difference plus screen unmixing, keeps see-through. */
  mode: KeyMode;
  hue: number;
  sat: number;
  value: number;
  soft: number;
  unmix: number;
  spill: number;
  black: number;
  white: number;
  gamma: number;
  grow: number;
  feather: number;
  /** Unmix only, percent: near-screen coverage that snaps to transparent. */
  tolerance: number;
  /** Unmix only, percent: near-solid coverage that snaps to opaque. */
  solid: number;
  /** Unmix only, 0–100: how much leftover screen colour in see-through pixels turns grey. */
  balance: number;
  /** Unmix only, px: reach of the per-pixel screen estimate; 0 uses the key colour everywhere. */
  screenRadius: number;
  /** Unmix only, 0–100: see-through edges next to solid pixels turn dark grey (the 干净 effect). */
  decolor: number;
}

export interface Raster {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

export interface Frame {
  name: string;
  hash: string;
  durationMs: number;
  blob: Blob;
}

export interface Clip {
  id: string;
  name: string;
  width: number;
  height: number;
  loop: boolean;
  frames: Frame[];
  screen: string | null;
  suggested?: string;
  hadZeroDuration?: boolean;
  /** GIF frames whose 0–10 ms delay was played as 100 ms, like browsers do. */
  shortDelays?: number;
}

export interface Recipe {
  shared: Settings;
  overrides: Record<number, Settings>;
  /** Preset the shared settings started from; lets the UI say "adjusted". */
  preset?: string;
}

// Keep the file interface of the original local workbench.
export interface RecipeFile {
  schema: "muxian.recipe/1";
  clip: string;
  name: string;
  frame: number;
  settings: Partial<Settings>;
  overrides: { index: number; image: string; settings: Partial<Settings> }[];
  /** Card the shared settings started from; older files have none. */
  preset?: string;
}

export interface Scale {
  width: number;
  height: number;
  filter: "box" | "nearest";
  hardAlpha: boolean;
}

export interface SequenceManifest {
  version: 1;
  size: [number, number];
  loop: boolean;
  frames: { path: string; duration_ms: number }[];
}
