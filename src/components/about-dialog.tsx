import { ExternalLink } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { UNIT, UNITS, UnitLogo, UnitPlate } from "slassgear-vi/sg-02";
import { version } from "../../package.json";

const SITE = "https://slassgear.com";

export function AboutDialog({ open, onOpenChange }: { open: boolean; onOpenChange(open: boolean): void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-mono text-base tracking-tight">
            <span>SG-02 Null Matte</span>
            <span className="rounded border bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
              v{version}
            </span>
          </DialogTitle>
          <DialogDescription>序列帧抠图工坊 · Browser-Local Web Worker + libwebp WASM</DialogDescription>
        </DialogHeader>

        <UnitPlate lang="zh" />

        <div className="space-y-2.5 text-xs leading-relaxed">
          <p className="text-foreground">
            前后贯通的矩形取景画框配光学青独眼，将绿幕与洋红底归零；左侧宽幅激光刮刀裁断色边，右侧双吸管触手逐帧校准取样。
          </p>
          <p className="text-muted-foreground">
            全部图像与序列计算留在本机浏览器中完成，无需上传或后端；独立开箱即用，也可经顶置快拆钳与 SG-01 宿主无缝回传。
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1 font-mono text-[11px] text-muted-foreground">
            <span className="rounded border px-1.5 py-0.5">FSL-1.1-MIT · Offline-First</span>
            <span className="rounded border px-1.5 py-0.5">Pure Web · WASM</span>
          </div>
          <p className="text-[11px] text-muted-foreground">个人和商业免费使用，禁止收费倒卖、套壳竞品和收费托管。</p>
        </div>

        <div className="space-y-2.5 border-t pt-3">
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span className="font-mono tracking-wider uppercase">SlassGear Series</span>
            <a
              href={SITE}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 hover:text-foreground hover:underline"
            >
              SlassGear · winkidney
              <ExternalLink className="size-3" />
            </a>
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {UNITS.map(unit => {
              const inner = (
                <>
                  <UnitLogo id={unit.id} size={24} still />
                  <div className="min-w-0 leading-tight">
                    <div className="truncate font-mono text-[10px] font-semibold">SG-{unit.id}</div>
                    <div className="truncate text-[11px] font-medium text-foreground">{unit.name}</div>
                    <div className="truncate text-[10px] text-muted-foreground">{unit.zh}</div>
                  </div>
                </>
              );
              if (unit.id === UNIT) {
                return (
                  <div
                    key={unit.id}
                    aria-current="page"
                    className="sg-host flex items-center gap-2 rounded-md border px-2 py-1.5"
                    style={{ borderColor: `${unit.c}99`, backgroundColor: `${unit.c}1a` }}
                  >
                    {inner}
                  </div>
                );
              }
              return (
                <a
                  key={unit.id}
                  href={SITE}
                  target="_blank"
                  rel="noreferrer"
                  className="sg-host flex items-center gap-2 rounded-md border px-2 py-1.5 text-muted-foreground transition-colors hover:border-foreground/30 hover:bg-accent hover:text-foreground"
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
