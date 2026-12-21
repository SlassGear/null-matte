import { ExternalLink } from "lucide-react";
import unitSprite from "@/assets/sg-02-unit-64.png";
import { MiniSuiteCartridge } from "@/components/brand";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { version } from "../../package.json";

const SUITE_UNITS = [
  { code: "SG-00" as const, name: "Magi Dock", subtitle: "代理指挥台", accent: "#f59e0b", href: "https://slassgear.com" },
  { code: "SG-01" as const, name: "Rift Frame", subtitle: "像素角色工坊", accent: "#f43f5e", href: "https://slassgear.com" },
  { code: "SG-02" as const, name: "Null Matte", subtitle: "序列帧抠图工坊", accent: "#22d3ee", href: "https://slassgear.com", current: true },
  { code: "SG-03" as const, name: "Tape Deck", subtitle: "本地作曲工坊", accent: "#4ade80", href: "https://slassgear.com" },
];

export function AboutDialog({ open, onOpenChange }: { open: boolean; onOpenChange(open: boolean): void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-mono text-base tracking-tight">
            <span>SG-02 Null Matte</span>
            <span className="rounded border border-cyan-500/40 bg-cyan-500/10 px-1.5 py-0.5 text-[11px] font-medium text-cyan-600 dark:text-cyan-300">
              v{version}
            </span>
          </DialogTitle>
          <DialogDescription>序列帧抠图工坊 · Browser-Local Web Worker + libwebp WASM</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-[144px_minmax(0,1fr)] sm:items-start">
          <div className="relative flex flex-col items-center justify-center rounded-md border border-[#323946] bg-[#14171d] p-2">
            <span className="absolute top-1.5 left-1.5 rounded border border-[#22d3ee]/40 bg-[#252a34] px-1 py-0.5 font-mono text-[10px] leading-none text-[#22d3ee]">
              SG-02
            </span>
            <img
              src={unitSprite}
              width={128}
              height={128}
              alt="SG-02 Null Matte 像素机体"
              className="size-32 shrink-0 select-none"
              style={{ imageRendering: "pixelated" }}
            />
          </div>

          <div className="space-y-2.5 text-xs leading-relaxed">
            <p className="text-foreground">
              前后贯通的矩形取景画框配光学青独眼，将绿幕与洋红底归零；左侧宽幅激光刮刀裁断色边，右侧双吸管触手逐帧校准取样。
            </p>
            <p className="text-muted-foreground">
              全部图像与序列计算留在本机浏览器中完成，无需上传或后端；独立开箱即用，也可经顶置快拆钳与 SG-01 宿主无缝回传。
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1 font-mono text-[11px] text-muted-foreground">
              <span className="rounded border px-1.5 py-0.5">MIT · Offline-First</span>
              <span className="rounded border px-1.5 py-0.5">Pure Web · WASM</span>
            </div>
          </div>
        </div>

        <div className="space-y-2.5 border-t pt-3">
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span className="font-mono tracking-wider uppercase">SlassGear Series</span>
            <a
              href="https://slassgear.com"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 hover:text-foreground hover:underline"
            >
              SlassGear · winkidney
              <ExternalLink className="size-3" />
            </a>
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {SUITE_UNITS.map(unit => {
              const inner = (
                <>
                  <MiniSuiteCartridge code={unit.code} accent={unit.accent} scale={2} />
                  <div className="min-w-0 leading-tight">
                    <div className="truncate font-mono text-[10px] font-semibold">{unit.code}</div>
                    <div className="truncate text-[11px] font-medium text-foreground">{unit.name}</div>
                    <div className="truncate text-[10px] text-muted-foreground">{unit.subtitle}</div>
                  </div>
                </>
              );
              if (unit.current) {
                return (
                  <div
                    key={unit.code}
                    aria-current="page"
                    className="flex items-center gap-2 rounded-md border border-[#22d3ee]/60 bg-[#22d3ee]/10 px-2 py-1.5"
                  >
                    {inner}
                  </div>
                );
              }
              return (
                <a
                  key={unit.code}
                  href={unit.href}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-2 rounded-md border px-2 py-1.5 text-muted-foreground transition-colors hover:border-foreground/30 hover:bg-accent hover:text-foreground"
                >
                  {inner}
                </a>
              );
            })}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
