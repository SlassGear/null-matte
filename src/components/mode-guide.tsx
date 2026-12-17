import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { AutoId } from "@/engine/recipes";
import { cn } from "@/lib/utils";

/** What the user mostly keys, asked once on first use; it decides which 自动 card is shown. */
export type Scenario = "soft" | "hard" | "unsure";

export const autoFor = (scenario: Scenario | undefined): AutoId => scenario === "hard" ? "auto-hard" : "auto";

export const scenarios: { id: Scenario; title: string; detail: string; recommend: string }[] = [
  {
    id: "soft", title: "插画、特效", detail: "有纱、烟、水花、玻璃、发丝这类半透明，想保留下来。",
    recommend: "推荐「自动」：绿幕、蓝幕用「保留半透明」，半透明部分透出背景，绿色去得干净。",
  },
  {
    id: "hard", title: "像素风、硬边角色", detail: "序列帧动画、卡通描边，想要清晰利落的轮廓。",
    recommend: "推荐「自动 · 硬边」：按背景色选色键，轮廓清晰，边缘不发虚。",
  },
  {
    id: "unsure", title: "还不确定", detail: "先试试看。",
    recommend: "推荐「自动」：按背景色选方案，效果不合适时再点其它卡片对比。",
  },
];

/** Which card suits which material; shown from the 怎么选 button. */
const modes: { title: string; when: string; note: string }[] = [
  {
    title: "自动", when: "不确定时用。按检测到的背景色选方案，面板会写明选了什么。",
    note: "使用场景选「像素风、硬边」时显示为「自动 · 硬边」：绿底、蓝底也用色键。",
  },
  {
    title: "保留半透明", when: "插画、特效：纱、烟、水花、玻璃、发丝要透出背景。",
    note: "绿幕、蓝幕效果最好；边缘偏柔，真正的绿色物体也会变透明。",
  },
  {
    title: "绿幕 · 黄幕（色键）", when: "像素风、硬边角色、卡通描边：轮廓清晰。",
    note: "只分透明和不透明加少量过渡；半透明特效会变实或被抠掉。",
  },
  {
    title: "洋红 · 保紫", when: "洋红底，角色有紫色披风、紫色描边。",
    note: "缩窄色域，紫色不会被误抠。「洋红 · 宽」抠得更干净，但紫色、粉色可能一起被抠掉。",
  },
  { title: "保留透明", when: "素材已经是透明底，只想缩放、导出。", note: "不做色键，只保留原有透明度。" },
];

function ScenarioPicker({ value, onChange }: { value?: Scenario; onChange(value: Scenario): void }) {
  const id = useId();
  return (
    <div role="radiogroup" aria-label="使用场景" className="grid gap-2">
      {scenarios.map(s => {
        const on = s.id === value;
        return (
          <button key={s.id} type="button" role="radio" aria-checked={on} aria-describedby={id + s.id}
            onClick={() => onChange(s.id)}
            className={cn("rounded-md border p-3 text-left focus-visible:outline-2",
              on ? "border-primary bg-accent" : "border-border hover:bg-accent/50")}>
            <span className="block text-sm font-medium">{s.title}</span>
            <span id={id + s.id} className="block text-xs text-muted-foreground">{s.detail}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Asked once on first use; skipping counts as 还不确定. */
export function FirstRunWizard({ open, onChoose }: { open: boolean; onChoose(scenario: Scenario): void }) {
  const [value, setValue] = useState<Scenario>();
  const picked = scenarios.find(s => s.id === value);
  return (
    <Dialog open={open} onOpenChange={next => { if (!next) onChoose("unsure"); }}>
      {/* A stray click outside should not count as an answer; 跳过, Esc and × do. */}
      <DialogContent className="sm:max-w-md" onInteractOutside={event => event.preventDefault()}>
        <DialogHeader>
          <DialogTitle>你主要抠什么素材？</DialogTitle>
          <DialogDescription>选一个最接近的场景，推荐对应的抠图方式。只问这一次，之后可以在「怎么选」里修改。</DialogDescription>
        </DialogHeader>
        <ScenarioPicker value={value} onChange={setValue} />
        <p className="min-h-10 text-xs text-muted-foreground" aria-live="polite">{picked?.recommend ?? ""}</p>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onChoose("unsure")}>跳过</Button>
          <Button disabled={!value} onClick={() => value && onChoose(value)}>使用推荐</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Scenario → card table, plus changing the first-run answer. */
export function ModeGuide({ open, onOpenChange, scenario, onScenario }: {
  open: boolean; onOpenChange(open: boolean): void; scenario?: Scenario; onScenario(scenario: Scenario): void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>抠图方式怎么选</DialogTitle>
          <DialogDescription>按素材选卡片；拿不准就用「自动」，再点其它卡片对比效果。</DialogDescription>
        </DialogHeader>
        <dl className="space-y-3 text-xs">
          {modes.map(m => (
            <div key={m.title}>
              <dt className="text-sm font-medium">{m.title}</dt>
              <dd>{m.when}</dd>
              {m.note && <dd className="text-muted-foreground">{m.note}</dd>}
            </div>
          ))}
        </dl>
        <section aria-label="我的使用场景" className="space-y-2 border-t pt-3">
          <p className="text-sm font-medium">我的使用场景</p>
          <p className="text-xs text-muted-foreground">决定「自动」怎么选，改完立即用于还没调过参数的素材和之后导入的素材。</p>
          <ScenarioPicker value={scenario} onChange={onScenario} />
        </section>
      </DialogContent>
    </Dialog>
  );
}
