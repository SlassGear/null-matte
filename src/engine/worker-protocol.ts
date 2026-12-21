import type { ImportOptions } from "./import-plan";
import type { Clip, Frame, Raster, Recipe, Scale, Settings } from "./types";

export interface RawPreview {
  raw: Raster;
}

export interface Preview extends RawPreview {
  keyed: Raster;
  transparent: number;
  partial: number;
  pixels: number;
  resized?: Raster;
}

export type FramePreview = Preview | RawPreview;

export interface PreviewRequest {
  kind: "preview";
  frame: Frame;
  settings: Settings | null;
  transient?: boolean;
  scale?: Scale;
}

export type ExportKind = "png" | "zip" | "webp";
export interface ExportRequest {
  kind: "export";
  format: ExportKind;
  clip: Clip;
  recipe: Recipe;
  frame: number;
  loop: boolean;
  scale?: Scale;
}

export type Job = ExportRequest
  | { kind: "import"; files: File[]; fps: number; options?: ImportOptions }
  | PreviewRequest;

export interface Results {
  export: Blob;
  import: Clip;
  preview: FramePreview;
}

export type WorkerResponse =
  | { id: number; event: "progress"; done: number; total: number; stage?: string }
  | { id: number; event: "done"; value: Blob | Clip | FramePreview }
  | { id: number; event: "error"; message: string };
