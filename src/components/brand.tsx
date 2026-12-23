import { Pixels, PixelSvg } from "./pixel";

/** Tiny 12x12 pixel dock-clamp icon for the SG-01 host docked badge. */
const DOCK_CLAMP = [
  "..OO....OO..",
  ".OSSO..OSSO.",
  ".OSCO..OCSO.",
  "..OOCCCCOO..",
  "...OOOOOO...",
  "..OSSSSSSO..",
  "..OSCCCCSO..",
  "..OSSSSSSO..",
  "...OOOOOO...",
];

export function DockClampIcon({ scale = 1 }: { scale?: number }) {
  return (
    <PixelSvg w={12} h={9} scale={scale} className="shrink-0">
      <Pixels
        grid={DOCK_CLAMP}
        palette={{
          O: "var(--cart-outline)",
          S: "var(--cart-bevel)",
          C: "var(--cart-cyan)",
        }}
      />
    </PixelSvg>
  );
}
