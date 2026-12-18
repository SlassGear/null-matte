import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { AutoId } from "@/engine/recipes";
import { cn } from "@/lib/utils";

/** What the user mostly keys, asked once on first use; it decides 自动's default effect. */
export type Scenario = "soft" | "hard" | "unsure";

export const autoFor = (scenario: Scenario | undefined): AutoId => scenario === "hard" ? "auto-hard" : "auto";

export const scenarios: { id: Scenario; title: string; detail: string; recommend: string }[] = [
  {
    id: "soft", title: "插画、特效", detail: "有纱、烟、水花、玻璃、发丝这类半透明，想保留下来。",
    recommend: "推荐「自动 · 保真」：绿底、蓝底用半透明，半透明部分透出背景，绿色去得干净。",
  },
  {
    id: "hard", title: "像素风、硬边角色", detail: "序列帧动画、卡通描边，想要清晰利落的轮廓。",
    recommend: "推荐「自动 · 硬边」：按背景色用色键，轮廓清晰，边缘不发虚。",
  },
  {
    id: "unsure", title: "还不确定", detail: "先试试看。",
    recommend: "推荐「自动 · 保真」：按背景色挑选方式，效果不合适时再换效果或方式对比。",
  },
];

/** The methods and their effects, shown from the 怎么选 button. */
const modes: { title: string; tag: string; when: string; effects?: string }[] = [
  {
    title: "自动", tag: "按背景色挑选",
    when: "绿底、蓝底用半透明，洋红底用「色键 · 保紫」，黄底用色键，透明底不去背景。工具栏下方会写明选了什么。",
    effects: "「保真」「干净」「硬边 · 像素图」决定绿底、蓝底用哪种；硬边是给像素图用的。",
  },
  {
    title: "半透明", tag: "插画 · 特效",
    when: "纱、烟、水花、玻璃、发丝保留半透明，背景亮度不均也能抠匀。",
    effects: "「保真」发梢保留原本颜色；「干净」主体旁的半透明边缘压成暗灰，放到任何背景都没有色边。",
  },
  {
    title: "色键", tag: "硬边 · 像素图",
    when: "像素画、序列帧、卡通描边：只分透明和不透明，轮廓清晰。半透明特效会变实或被抠掉。",
    effects: "洋红底时可选「保紫」（紫色不被误抠）或「宽」（抠得更干净）。",
  },
  { title: "不去背景", tag: "已是透明底", when: "素材已经是透明底，只想缩放、导出。" },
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
          <DialogDescription>先按素材选方式，再选效果；拿不准就用「自动」，它会写明选了什么。</DialogDescription>
        </DialogHeader>
        <dl className="space-y-3 text-xs">
          {modes.map(m => (
            <div key={m.title}>
              <dt className="text-sm font-medium">{m.title} <span className="text-xs font-normal text-muted-foreground">{m.tag}</span></dt>
              <dd>{m.when}</dd>
              {m.effects && <dd className="text-muted-foreground">效果：{m.effects}</dd>}
            </div>
          ))}
        </dl>
        <p className="text-xs text-muted-foreground">以前的「绿幕」「黄幕」「洋红 · 宽」卡片 = 色键 + 对应背景色；「保留透明」= 不去背景。</p>
        <section aria-label="我的使用场景" className="space-y-2 border-t pt-3">
          <p className="text-sm font-medium">我的使用场景</p>
          <p className="text-xs text-muted-foreground">决定「自动」默认用「保真」还是「硬边」，改完立即用于还没调过参数的素材和之后导入的素材。</p>
          <ScenarioPicker value={scenario} onChange={onScenario} />
        </section>
      </DialogContent>
    </Dialog>
  );
}
