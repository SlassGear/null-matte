import type { Raster, Settings } from "./types";

export type NumericSetting = Exclude<keyof Settings, "enabled" | "color" | "mode">;
export interface Field {
  key: NumericSetting;
  name: string;
  min: number;
  max: number;
  step: number;
  hint: string;
  unit?: string;
  digits?: number;
}

export const fields: Field[];
export const alphaFields: Field[];
export const unmixFields: Field[];
export function parseHex(value: unknown): [number, number, number] | null;
export function asHex(rgb: number[]): string;
export function defaults(screen?: string | null): Settings;
export function estimateBorder(raster: Raster): string | null;
export function keyFrame(raster: Raster, settings: Settings): {
  data: Uint8ClampedArray<ArrayBuffer>;
  transparent: number;
  partial: number;
  pixels: number;
};
