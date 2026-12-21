import { useId } from "react";
import { Pixels, PixelSvg } from "./pixel";

// SG-02 Null Matte marks: 20x18 cut-corner micro-cartridge with smoked glass,
// top-right optical-cyan LED, diagonal cyan laser slicing matte/checkerboard,
// plus 7-row pixel wordmark "null matte." and 32x32 scanning cartridge for
// real time-consuming operations (WASM WebP init, large sequence unpack/export).

export const MARK_W = 20;
export const MARK_H = 18;

// 20x18 cut-corner micro-cartridge shell: 45° top-left chamfer, top grip,
// top-right optical cyan LED socket, smoked glass window with 45° glint,
// and bottom gold edge-connector contacts.
export const MICRO_CART_SHELL = [
  "....OOOOOOOOOOOOOOO.",
  "...OHHHHHHHHHHHHHHSO",
  "..OHSSOOOOOSSSSOOOSO",
  ".OHSSSSSSSSSSSSOOOSO",
  "OHOOOOOOOOOOOOOOOOSO",
  "OSGRGGGGGGGGGGGGGGSO",
  "OSRGGGGGGGGGGGGGGGSO",
  "OSGGGGGGGGGGGGGGGGSO",
  "OSGGGGGGGGGGGGGGGGSO",
  "OSGGGGGGGGGGGGGGGGSO",
  "OSGGGGGGGGGGGGGGGGSO",
  "OSGGGGGGGGGGGGGGGGSO",
  "OSGGGGGGGGGGGGGGGGSO",
  "OSGGGGGGGGGGGGGGGGSO",
  "OSOOOOOOOOOOOOOOOOSO",
  "OSSSSSSSSSSSSSSSSSSO",
  "OOSSOPOPOPOPOPOPSSOO",
  ".OOOOOOOOOOOOOOOOOO.",
];

// 12x7 interior inside the smoked glass window (placed at x=4, y=6):
// upper-left solid matte (M) and lower-right 2x2 alpha checkerboard (K).
export const MICRO_MATTE_BASE = [
  "MMMMMM......",
  "MMMMM......K",
  "MMMM....KK..",
  "MMM.....KK..",
  "MM....KK..KK",
  "M.....KK..KK",
  "....KK..KK..",
];

// Diagonal optical-cyan laser cut line (12x7 at x=4, y=6) slicing between the
// solid matte and checkerboard; sweeps top-left -> bottom-right on hover.
export const MICRO_LASER_LINE = [
  ".......C....",
  "......C.....",
  ".....C......",
  "....C.......",
  "...C........",
  "..C.........",
  ".C..........",
];

// Full 32x32 SG-02 cartridge shell for real heavy operations:
// 45° top-left chamfer, 3 top grip grooves, 3 top-right cyan LED sockets,
// smoked glass window, lower-left exposed gear, lower-right "02" engraving,
// and bottom edge-connector pins.
export const FULL_CART_SHELL = [
  "................................",
  "........OOOOOOOOOOOOOOOOOOOOO...",
  ".......OHHHHHHHHHHHHHHHHHHHHSO..",
  "......OHSSOOOOOOOSOOOOOOOOOOSO..",
  ".....OHSSSSSSSSSSSOOOOOOOOOOSO..",
  "....OHSSSSOOOOOOOSOOOOOOOOOOSO..",
  "...OHSSSSSSSSSSSSSOOOOOOOOOOSO..",
  "..OHSSSSSSOOOOOOOSSSSSSSSSSSSO..",
  "..OHSSOOOOOOOOOOOOOOOOOOOOSSSO..",
  "..OSSOGGRGRGGGGGGGGGGGGGGGOSSO..",
  "..OSOGGRGRGGGGGGGGGGGGGGGGGOSO..",
  "..OSOGGRGGGGGGGGGGGGGGGGGGGOSO..",
  "..OSOGGGGGGGGGGGGGGGGGGGGGGOSO..",
  "..OSOGGGGGGGGGGGGGGGGGGGGGGOSO..",
  "..OSOGGGGGGGGGGGGGGGGGGGGGGOSO..",
  "..OSOGGGGGGGGGGGGGGGGGGGGGGOSO..",
  "..OSOGGGGGGGGGGGGGGGGGGGGGGOSO..",
  "..OSOGGGGGGGGGGGGGGGGGGGGGGOSO..",
  "..OSOGGGGGGGGGGGGGGGGGGGGGGOSO..",
  "..OSOGTGTGGGGGGHHHHHHHHHHHHOSO..",
  "..OSOGTGTGGGGGGHOOOOOOOOOOOOSO..",
  "..OSOTTTTTTGGGHSOTTTTOTTTTOSSO..",
  "..OSOTHOTTTTGOSSOTOOTOOOOTOSSO..",
  "..OSOTTOOTTTGOSSOTOOTOTTTTOSSO..",
  "..OSOTHOTTTTGOSSOTOOTOTOOOOSSO..",
  "..OSOTTTTTTGGSSSOTTTTOTTTTOSSO..",
  "..OSOGTGTGGGGSSSOOOOOOOOOOOSSO..",
  "..OSSSSSSSSSSSSSSOOOOOOOOOOSSO..",
  "..OSSSSSOPPOPPOPPOPPOPPOSSSSSO..",
  "...OSSSSOPPOPPOPPOPPOPPOSSSSO...",
  "....OOOOOOOOOOOOOOOOOOOOOOOO....",
  "................................",
];

// 16x9 checkerboard + solid matte inside the 32x32 glass window (x=8, y=10).
export const FULL_MATTE_BASE = [
  "..MMMMMMMM......",
  "..MMMMMMM.....KK",
  "..MMMMMM......KK",
  "..MMMMM.....KK..",
  "..MMMM......KK..",
  "..MMM.....KK..KK",
  "..MM......KK..KK",
  "..M.....KK..KK..",
  "........KK..KK..",
];

export const FULL_LASER_LINE = [
  "...........CC...",
  "..........CC....",
  ".........CC.....",
  "........CC......",
  ".......CC.......",
  "......CC........",
  ".....CC.........",
  "....CC..........",
  "...CC...........",
];

// Stationary dark-steel dock slot for the scanning animation (36x8).
export const DOCK_SLOT = [
  ".OOOOO........................OOOOO.",
  "OHSSSO........................OSSSHO",
  "OSSSSOOOOOOOOOOOOOOOOOOOOOOOOOOSSSSO",
  "OSSHSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSO",
  "OSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSO",
  "OSOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOSO",
  ".OOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOOO.",
  "....................................",
];

const SHELL_COLORS = {
  O: "var(--cart-outline)",
  S: "var(--cart-shell)",
  H: "var(--cart-bevel)",
  G: "var(--cart-glass)",
  R: "var(--cart-glint)",
  T: "var(--cart-steel)",
  P: "var(--cart-pin)",
};

const CYAN_COLORS = {
  C: "var(--cart-cyan)",
  L: "var(--cart-cyan)",
};

const DIM_CYAN_COLORS = {
  L: "var(--cart-cyan-dim)",
};

const MATTE_COLORS = {
  M: "var(--cart-matte)",
  K: "var(--cart-check)",
};

// Lowercase 7-row pixel font (ascenders rows 0-1, x-height rows 2-6),
// matching the shared SlassGear wordmark grammar from SG-00 Magi Dock.
export const GLYPHS: Record<string, string[]> = {
  " ": ["..", "..", "..", "..", "..", "..", ".."],
  a: ["....", "....", ".##.", "...#", ".###", "#..#", ".###"],
  e: ["....", "....", ".##.", "#..#", "####", "#...", ".###"],
  l: ["#.", "#.", "#.", "#.", "#.", "#.", ".#"],
  m: [".....", ".....", "##.##", "#.#.#", "#.#.#", "#...#", "#...#"],
  n: ["....", "....", "###.", "#..#", "#..#", "#..#", "#..#"],
  t: ["...", ".#.", "###", ".#.", ".#.", ".#.", "..#"],
  u: ["....", "....", "#..#", "#..#", "#..#", "#..#", ".###"],
};

export function wordmark(word: string): { x: number; glyph: string[] }[] {
  let x = 0;
  return [...word].map(ch => {
    const glyph = GLYPHS[ch];
    if (!glyph) throw new Error(`Missing pixel glyph for "${ch}"`);
    const at = { x, glyph };
    x += glyph[0].length + 1;
    return at;
  });
}

/** Header lockup: 20x18 dynamic micro-cartridge + "null matte." 7-row pixel wordmark. */
export function NullMatteLockup({ scale = 2 }: { scale?: number }) {
  const clipId = useId();
  const letters = wordmark("null matte");
  const last = letters[letters.length - 1];
  const textX = MARK_W + 3;
  const width = textX + last.x + last.glyph[0].length + 1 + 2;
  const textY = 6;

  return (
    <PixelSvg w={width} h={MARK_H} scale={scale} label="Null Matte" className="sg-logo">
      <defs>
        <clipPath id={clipId}>
          <rect x="2" y="5" width="16" height="9" />
        </clipPath>
      </defs>
      <Pixels grid={MICRO_CART_SHELL} palette={SHELL_COLORS} />
      <Pixels grid={["LL", "LL"]} palette={DIM_CYAN_COLORS} x={15} y={2} />
      <Pixels grid={["LL", "LL"]} palette={CYAN_COLORS} x={15} y={2} className="sg-led-flash" />
      <g clipPath={`url(#${clipId})`}>
        <Pixels grid={MICRO_MATTE_BASE} palette={MATTE_COLORS} x={4} y={6} />
        <Pixels grid={MICRO_LASER_LINE} palette={CYAN_COLORS} x={4} y={6} className="sg-laser-sweep" />
      </g>
      {letters.map((l, i) => (
        <Pixels key={i} grid={l.glyph} palette={{ "#": "currentColor" }} x={textX + l.x} y={textY} />
      ))}
      <Pixels grid={["CC", "CC"]} palette={CYAN_COLORS} x={width - 2} y={textY + 5} />
    </PixelSvg>
  );
}

/** Real-operation scanning cartridge animation (WASM init / large sequence unpack & export). */
export function NullMatteScanner({ scale = 2 }: { scale?: number }) {
  const clipId = useId();
  const ledPositions = [19, 22, 25];

  return (
    <PixelSvg w={36} h={40} scale={scale} className="sg-scanner px-anim">
      <defs>
        <clipPath id={clipId}>
          <rect x="7" y="10" width="19" height="10" />
        </clipPath>
      </defs>
      <g className="sg-cart-insert">
        <g transform="translate(2 4)">
          <Pixels grid={FULL_CART_SHELL} palette={SHELL_COLORS} />
          {ledPositions.map((lx, i) => (
            <Pixels key={`dim-${i}`} grid={["LL", "LL"]} palette={DIM_CYAN_COLORS} x={lx} y={4} />
          ))}
          {ledPositions.map((lx, i) => (
            <Pixels
              key={`led-${i}`}
              grid={["LL", "LL"]}
              palette={CYAN_COLORS}
              x={lx}
              y={4}
              className={`sg-scan-led sg-scan-led-${i + 1}`}
            />
          ))}
          <g clipPath={`url(#${clipId})`}>
            <Pixels grid={FULL_MATTE_BASE} palette={MATTE_COLORS} x={8} y={10} />
            <Pixels grid={FULL_LASER_LINE} palette={CYAN_COLORS} x={8} y={10} className="sg-scan-beam" />
          </g>
        </g>
      </g>
      <Pixels grid={DOCK_SLOT} palette={SHELL_COLORS} x={0} y={32} />
      <Pixels grid={["CCCCCCCCCCCCCCCC"]} palette={CYAN_COLORS} x={10} y={34} className="sg-dock-spark" />
    </PixelSvg>
  );
}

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

/** 12x12 mini cut-corner cartridge icon for the 4 SlassGear suite units in About. */
const MINI_CART_SHELL = [
  "...OOOOOOOO.",
  "..OHHHHHHHSO",
  ".OHSSOOSSCSO",
  "OHSSSSSSSSSO",
  "OSGGGGGGGGSO",
  "OSGGGGGGGGSO",
  "OSGGGGGGGGSO",
  "OSGGGGGGGGSO",
  "OSGGGGGGGGSO",
  "OSSSSSSSSSSO",
  "OOSOPOPOPSOO",
  ".OOOOOOOOOO.",
];

const MINI_CORES: Record<"SG-00" | "SG-01" | "SG-02" | "SG-03", string[]> = {
  "SG-00": ["........", ".A.B.D..", "........", ".CCCCCC.", "........"],
  "SG-01": [".CCCC...", ".C..C...", ".C.CCCC.", "...C..C.", "...CCCC."],
  "SG-02": [".CCC.C..", ".CC.C...", ".C.C.C..", "..C.C.C.", ".C...C.."],
  "SG-03": [".CC..CC.", ".CC..CC.", "........", "..C.C.C.", ".CC.C.C."],
};

export function MiniSuiteCartridge({
  code,
  accent,
  scale = 2,
}: {
  code: "SG-00" | "SG-01" | "SG-02" | "SG-03";
  accent: string;
  scale?: number;
}) {
  return (
    <PixelSvg w={12} h={12} scale={scale} className="shrink-0">
      <Pixels
        grid={MINI_CART_SHELL}
        palette={{
          ...SHELL_COLORS,
          C: accent,
        }}
      />
      <Pixels
        grid={MINI_CORES[code]}
        palette={{
          C: accent,
          A: "#f28c5c",
          B: "#b5bfcb",
          D: "#7da3ff",
        }}
        x={2}
        y={4}
      />
    </PixelSvg>
  );
}
