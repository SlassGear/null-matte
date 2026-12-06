import { CircleHelp, Crosshair, Pin, RotateCcw, ScanSearch } from "lucide-react";
import { useId, useState, type ReactNode, type Ref } from "react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { alphaFields, asHex, fields, parseHex, type Field } from "@/engine/key.js";
import { presets, type Preset } from "@/engine/recipes";
import type { Settings } from "@/engine/types";
import { cn } from "@/lib/utils";

const labels: Record<Field["key"], string> = {
  hue: "背景容差", sat: "最低饱和度", value: "最低亮度", soft: "过渡柔度",
  unmix: "幕布反混合", spill: "补色抑制", black: "Alpha 黑场", white: "Alpha 白场",
  gamma: "Alpha 伽马", grow: "边缘扩张", feather: "边缘羽化",
};
const hints: Record<Field["key"], string> = {
  hue: "和背景色有多接近就会被去掉。越大去得越多；衣服或特效颜色接近背景色时调小。",
  sat: "比这更灰的颜色不会被当成背景。调低能去掉偏灰的背景残留，但也可能误伤灰色部分。",
  value: "比这更暗的颜色不会被当成背景。调低能去掉阴影里的背景色；要保留深紫色投影时不要太低。",
  soft: "0 是硬边，只有全透明和不透明。调大后边缘留出半透明过渡；像素风素材通常保持较低。",
  unmix: "把半透明边缘里混进去的背景色扣掉，减少一圈彩色光晕。只改颜色，不改透明度。",
  spill: "压掉轮廓附近被背景映出的颜色（绿边、粉边）。只作用在边缘附近。",
  black: "透明度低于这个值的像素变成全透明，用来清掉淡淡的残影。",
  white: "透明度高于这个值的像素变成完全不透明，让主体更实。",
  gamma: "调整半透明区域的浓淡：大于 1 更实，小于 1 更透。",
  grow: "负值把轮廓往里收，去掉一圈背景边；正值往外扩。单位是原图像素。",
  feather: "把边缘透明度稍微模糊，边缘更柔和。像素风素材一般保持 0。",
};

const byKey = (keys: Field["key"][]) => [...fields, ...alphaFields].filter(f => keys.includes(f.key));
const basicFields = byKey(["hue", "soft"]);
const chromaFields = byKey(["sat", "value", "unmix", "spill"]);
const shapeFields = byKey(["black", "white", "gamma", "grow", "feather"]);
export type AdvancedGroup = "" | "chroma" | "alpha" | "frame" | "save";

export function Hint({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`说明：${label}`}
          className="inline-grid size-5 shrink-0 place-items-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-2">
          <CircleHelp className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent><p className="font-medium">{label}</p><p className="mt-1 text-muted-foreground">{children}</p></PopoverContent>
    </Popover>
  );
}

function Swatch({ preset }: { preset: Preset }) {
  const alpha = !preset.settings.enabled;
  return <span aria-hidden="true" className="size-3 shrink-0 rounded-full border border-black/20"
    style={alpha ? { background: "repeating-conic-gradient(#bbb 0 25%, #fff 0 50%) 0 0 / 6px 6px" }
      : { background: preset.settings.color }} />;
}

export interface PresetCardsProps {
  custom: Preset[];
  active?: string;
  adjusted: boolean;
  onPreset: (preset: Preset) => void;
}

/** Background presets as cards; the highlighted card is the preset the current values came from. */
export function PresetCards({ custom, active, adjusted, onPreset }: PresetCardsProps) {
  return (
    <div role="radiogroup" aria-label="背景预设" className="flex max-w-full items-center gap-1.5 overflow-x-auto">
      {[...presets, ...custom].map(p => {
        const on = p.id === active;
        return (
          <div key={p.id} className={cn("flex shrink-0 items-center rounded-md border pr-1",
            on ? "border-primary bg-accent" : "border-border")}>
            <button type="button" role="radio" aria-checked={on} title={p.detail}
              onClick={() => onPreset(p)}
              className="flex items-center gap-1.5 rounded-md py-1 pl-2 text-xs whitespace-nowrap focus-visible:outline-2">
              <Swatch preset={p} />
              <span className={on ? "font-semibold" : undefined}>{p.title}</span>
              {p.id === "magenta-protect" && <span className="text-[10px] text-muted-foreground">推荐</span>}
              {on && adjusted && <Badge variant="outline" className="h-4 px-1 text-[10px]">已调整</Badge>}
            </button>
            <Hint label={p.title}>{p.detail}{on && adjusted ? " 再点一次可还原为预设值。" : ""}</Hint>
          </div>
        );
      })}
    </div>
  );
}

export function ScreenColor({ settings, disabled, onChange }: {
  settings: Settings; disabled: boolean; onChange: (patch: Partial<Settings>) => void;
}) {
  return (
    <div className={cn("flex items-center gap-1.5", !settings.enabled && "opacity-60")}>
      <span className="text-xs text-muted-foreground">背景色</span>
      <Input type="color" aria-label="选择背景色" className="h-8 w-9 shrink-0 px-1" value={settings.color}
        disabled={disabled} onChange={e => onChange({ color: e.target.value, enabled: true })} />
      <Input aria-label="背景色十六进制值" className="h-8 w-22 font-mono text-xs uppercase" maxLength={7} key={settings.color}
        disabled={disabled} defaultValue={settings.color}
        onBlur={event => {
          const color = parseHex(event.target.value);
          if (color) onChange({ color: asHex(color), enabled: true });
          else event.target.value = settings.color;
        }}
        onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} />
    </div>
  );
}

export function PickColorButton({ picking, canSample, onPick }: { picking: boolean; canSample: boolean; onPick: () => void }) {
  return (
    <Button size="sm" variant={picking ? "default" : "outline"} aria-pressed={picking}
      onClick={onPick} disabled={!canSample && !picking}><Crosshair />从画面取色</Button>
  );
}
export function EstimateButton({ canSample, onEstimate }: { canSample: boolean; onEstimate: () => void }) {
  return <Button size="sm" variant="outline" onClick={onEstimate} disabled={!canSample}
    title="取画面四周最常见的颜色作为背景色"><ScanSearch />边缘估色</Button>;
}

export interface SettingsPanelProps {
  settings: Settings;
  /** Values of the preset the settings started from; groups that differ get a dot. */
  base?: Settings;
  disabled: boolean;
  hasClip: boolean;
  pinned: boolean;
  pendingTitle?: string;
  advancedGroup: AdvancedGroup;
  alphaTrigger: Ref<HTMLButtonElement>;
  onAdvancedChange: (group: AdvancedGroup) => void;
  onChange: (patch: Partial<Settings>) => void;
  onSavePreset: (name: string) => void;
  onPin: () => void;
  onReset: () => void;
}

export function SettingsPanel(props: SettingsPanelProps) {
  const { settings, disabled, base } = props;
  const id = useId();
  const [name, setName] = useState("");
  const changed = (list: Field[]) => !!base && list.some(f => Math.abs(settings[f.key] - base[f.key]) > 1e-9);
  const mark = (on: boolean) => on && <span className="ml-1.5 inline-block size-1.5 rounded-full bg-primary align-middle"
    role="img" aria-label="已改动" />;
  const setting = (f: Field) => {
    const value = settings[f.key];
    return (
      <div key={f.key} className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-0.5">
            <Label id={id + f.key} className="text-xs">{labels[f.key]}</Label>
            <Hint label={labels[f.key]}>{hints[f.key]}</Hint>
          </span>
          <output className="text-xs tabular-nums text-muted-foreground">
            {f.digits == null ? value : value.toFixed(f.digits)}{f.unit === "px" ? " px" : f.unit}
          </output>
        </div>
        <Slider aria-labelledby={id + f.key} value={[value]} min={f.min} max={f.max} step={f.step}
          disabled={disabled || (!settings.enabled && !alphaFields.includes(f))}
          onValueChange={([v]) => props.onChange({ [f.key]: v })} />
      </div>
    );
  };
  return (
    <div className="space-y-4 p-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">微调</h2>
          <p className="text-xs text-muted-foreground">{props.pinned ? "正在单独调整当前帧。" : "大多数素材选好预设就够了。"}</p>
        </div>
        <Button size="sm" variant="ghost" onClick={props.onReset} disabled={disabled}>
          <RotateCcw /> 还原
        </Button>
      </div>
      {!settings.enabled && <p className="rounded-md bg-muted p-2 text-xs text-muted-foreground">
        “保留透明”不做色键；要去背景请选上方的背景预设或背景色。
      </p>}
      <section className="space-y-4" aria-label="基础参数">{basicFields.map(setting)}</section>
      <Accordion type="single" collapsible value={props.advancedGroup}
        onValueChange={value => props.onAdvancedChange(value as AdvancedGroup)}>
        <AccordionItem value="chroma" disabled={disabled}>
          <AccordionTrigger><span>颜色范围与去色边{mark(changed(chromaFields))}</span></AccordionTrigger>
          <AccordionContent className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-0.5">
                <Label htmlFor={id + "enabled"} className="text-xs">启用色键</Label>
                <Hint label="启用色键">关闭后不去背景，只保留素材原有的透明度。</Hint>
              </span>
              <Switch id={id + "enabled"} checked={settings.enabled} disabled={disabled}
                onCheckedChange={enabled => props.onChange({ enabled })} />
            </div>
            {chromaFields.map(setting)}
          </AccordionContent>
        </AccordionItem>
        <AccordionItem value="alpha" disabled={disabled}>
          <AccordionTrigger ref={props.alphaTrigger}><span>透明度与轮廓{mark(changed(shapeFields))}</span></AccordionTrigger>
          <AccordionContent className="space-y-4">{shapeFields.map(setting)}</AccordionContent>
        </AccordionItem>
        <AccordionItem value="frame" disabled={!props.hasClip}>
          <AccordionTrigger><span>单独调整某一帧{mark(props.pinned)}</span></AccordionTrigger>
          <AccordionContent className="space-y-2">
            <p className="text-xs text-muted-foreground">
              {props.pinned ? "当前帧使用自己的参数，其余帧不受影响。" : "整段默认共用一套参数。个别帧效果不好时，可以只给这一帧单独调参。"}
            </p>
            <Button size="sm" className="w-full" variant={props.pinned ? "secondary" : "outline"} onClick={props.onPin}>
              <Pin />{props.pinned ? "恢复使用整段参数" : "给当前帧单独调参"}
            </Button>
          </AccordionContent>
        </AccordionItem>
        <AccordionItem value="save" disabled={disabled}>
          <AccordionTrigger>保存为我的预设</AccordionTrigger>
          <AccordionContent>
            <form className="flex gap-2" onSubmit={e => {
              e.preventDefault();
              if (!name.trim()) return;
              props.onSavePreset(name.trim());
              setName("");
            }}>
              <Input aria-label="预设名称" placeholder="预设名称" value={name} maxLength={50} onChange={e => setName(e.target.value)} />
              <Button type="submit" size="sm" disabled={!name.trim()}>保存</Button>
            </form>
            <p className="mt-2 text-xs text-muted-foreground">只保存当前参数，会出现在上方预设里。</p>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
      {!props.hasClip && <p className="text-xs text-muted-foreground">
        {props.pendingTitle ? `载入素材后使用「${props.pendingTitle}」。` : "可以先选预设，载入素材后再看效果。"}
      </p>}
    </div>
  );
}
