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
import { alphaFields, asHex, fields, parseHex, unmixFields, type Field } from "@/engine/key.js";
import { isAuto, presets, resolveAuto, type AutoId, type Preset } from "@/engine/recipes";
import type { Settings } from "@/engine/types";
import { cn } from "@/lib/utils";

const labels: Record<Field["key"], string> = {
  hue: "背景容差", sat: "最低饱和度", value: "最低亮度", soft: "过渡柔度",
  unmix: "幕布反混合", spill: "补色抑制", black: "Alpha 黑场", white: "Alpha 白场",
  gamma: "Alpha 伽马", grow: "边缘扩张", feather: "边缘羽化",
  tolerance: "背景容差", solid: "实心阈值", balance: "溢色平衡", screenRadius: "渐变幕布",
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
  tolerance: "离背景色多近就算完全透明。调大能清掉背景上的残留和噪点；太大会把很淡的烟雾、纱也一起清掉。",
  solid: "接近不透明的像素直接算作完全不透明。主体里出现斑驳的透明点时调大；想保留半透明就保持 0。",
  balance: "把半透明部分（发丝、纱、烟）里残留的背景色压成中性灰。调大去色更彻底，但透明物体本身的颜色也会变淡。",
  screenRadius: "背景一边亮一边暗时，按附近的背景色来抠，抠得更均匀。数值是参考范围（原图像素）；0 表示整张图只用一个背景色。",
};
const erosion: Field = { key: "grow", name: "边缘腐蚀", min: 0, max: 5, step: 1, unit: "px", hint: "" };
const erosionHint = "把轮廓往里收几个像素，去掉残留的一圈背景色，或原图自带的深色描边。单位是原图像素。";

const byKey = (keys: Field["key"][]) => [...fields, ...alphaFields].filter(f => keys.includes(f.key));
const basicFields = byKey(["hue", "soft"]);
const chromaFields = byKey(["sat", "value", "unmix", "spill"]);
const shapeFields = byKey(["black", "white", "gamma", "grow", "feather"]);
const unmixBasic = [unmixFields.find(f => f.key === "tolerance")!];
const unmixColor = unmixFields.filter(f => f.key !== "tolerance");
// In unmix mode erosion is a basic slider, so the signed grow slider is not shown twice.
const unmixShape = shapeFields.filter(f => f.key !== "grow");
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

const checker = "repeating-conic-gradient(#bbb 0 25%, #fff 0 50%) 0 0 / 6px 6px";

function Swatch({ preset, screen }: { preset: Preset; screen?: string | null }) {
  const color = parseHex(screen) ? screen! : preset.settings.color;
  const style = isAuto(preset.id)
    ? { background: "conic-gradient(#04ed0d 0 25%, #1f4cff 0 50%, #e603bb 0 75%, #f4ef00 0)" }
    : preset.id === "unmix" ? { background: `linear-gradient(135deg, ${color} 50%, transparent 50%), ${checker}` }
      : !preset.settings.enabled ? { background: checker } : { background: preset.settings.color };
  return <span aria-hidden="true" className="size-3 shrink-0 rounded-full border border-black/20" style={style} />;
}

export interface PresetCardsProps {
  custom: Preset[];
  active?: string;
  adjusted: boolean;
  /** Detected screen of the loaded clip; undefined before anything is loaded. */
  screen?: string | null;
  /** The 自动 card the user's scenario shows; the other one appears only while it is active. */
  auto: AutoId;
  onPreset: (preset: Preset) => void;
}

/** Text for a card's hint: 自动 says what it picked, 保留半透明 warns on screens it does not suit. */
function cardDetail(preset: Preset, screen: string | null | undefined) {
  if (screen === undefined) return preset.detail;
  const auto = resolveAuto(screen);
  if (isAuto(preset.id)) return `${preset.detail} 当前：${resolveAuto(screen, preset.id === "auto-hard").label}。`;
  if (preset.id === "unmix" && (auto.preset?.id === "magenta-protect" || auto.preset?.id === "yellow")) {
    return `${preset.detail} 当前背景是${auto.preset.id === "yellow" ? "黄色" : "洋红色"}，颜色相近的${auto.preset.id === "yellow" ? "橙色、金色" : "紫色、粉色"}部分也会变成半透明。`;
  }
  return preset.detail;
}

/** Background presets as cards; the highlighted card is the preset the current values came from. */
export function PresetCards({ custom, active, adjusted, screen, auto, onPreset }: PresetCardsProps) {
  return (
    <div role="radiogroup" aria-label="背景预设" className="flex max-w-full items-center gap-1.5 overflow-x-auto">
      {[...presets, ...custom].filter(p => !isAuto(p.id) || p.id === auto || p.id === active).map(p => {
        const on = p.id === active;
        const detail = cardDetail(p, screen);
        return (
          <div key={p.id} className={cn("flex shrink-0 items-center rounded-md border pr-1",
            on ? "border-primary bg-accent" : "border-border")}>
            <button type="button" role="radio" aria-checked={on} title={detail}
              onClick={() => onPreset(p)}
              className="flex items-center gap-1.5 rounded-md py-1 pl-2 text-xs whitespace-nowrap focus-visible:outline-2">
              <Swatch preset={p} screen={screen} />
              <span className={on ? "font-semibold" : undefined}>{p.title}</span>
              {isAuto(p.id) && on && screen !== undefined &&
                <span className="text-[10px] text-muted-foreground">{resolveAuto(screen, p.id === "auto-hard").label}</span>}
              {p.id === "magenta-protect" && <span className="text-[10px] text-muted-foreground">推荐</span>}
              {on && adjusted && <Badge variant="outline" className="h-4 px-1 text-[10px]">已调整</Badge>}
            </button>
            <Hint label={p.title}>{detail}{on && adjusted ? " 再点一次可还原为预设值。" : ""}</Hint>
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
  /** 自动 is chosen but nothing is loaded, so which keying mode it uses is not known yet. */
  pendingAuto?: boolean;
  /** Set while 自动 is the active card: what it picked and why. */
  auto?: { title: string; label: string; reason: string };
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
  const unmix = settings.mode === "unmix";
  const setting = (f: Field) => {
    // Erosion is the negative half of grow, shown as a positive width.
    const eroding = f === erosion;
    const value = eroding ? Math.max(0, -settings.grow) : settings[f.key];
    const label = eroding ? erosion.name : labels[f.key];
    return (
      <div key={f.key} className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-0.5">
            <Label id={id + f.key} className="text-xs">{label}</Label>
            <Hint label={label}>{eroding ? erosionHint : hints[f.key]}</Hint>
          </span>
          <output className="text-xs tabular-nums text-muted-foreground">
            {f.digits == null ? value : value.toFixed(f.digits)}{f.unit === "px" ? " px" : f.unit}
          </output>
        </div>
        <Slider aria-labelledby={id + f.key} value={[value]} min={f.min} max={f.max} step={f.step}
          disabled={disabled || (!settings.enabled && !alphaFields.some(a => a.key === f.key))}
          onValueChange={([v]) => props.onChange({ [f.key]: eroding ? -v : v })} />
      </div>
    );
  };
  const basic = unmix ? [...unmixBasic, erosion] : basicFields;
  const color = unmix ? unmixColor : chromaFields;
  // A grown edge (from a recipe) stays adjustable; erosion alone is the basic slider.
  const shape = unmix && settings.grow <= 0 ? unmixShape : shapeFields;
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
      {props.auto && <p className="rounded-md bg-muted p-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{props.auto.title}：{props.auto.label}</span>{" "}{props.auto.reason}
      </p>}
      {!settings.enabled && <p className="rounded-md bg-muted p-2 text-xs text-muted-foreground">
        “保留透明”不做色键；要去背景请选上方的背景预设或背景色。
      </p>}
      <section className="space-y-4" aria-label="基础参数">{basic.map(setting)}</section>
      <Accordion type="single" collapsible value={props.advancedGroup}
        onValueChange={value => props.onAdvancedChange(value as AdvancedGroup)}>
        <AccordionItem value="chroma" disabled={disabled}>
          <AccordionTrigger><span>颜色范围与去色边{mark(changed(color))}</span></AccordionTrigger>
          <AccordionContent className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-0.5">
                <Label htmlFor={id + "enabled"} className="text-xs">去除背景</Label>
                <Hint label="去除背景">关闭后不去背景，只保留素材原有的透明度。</Hint>
              </span>
              <Switch id={id + "enabled"} checked={settings.enabled} disabled={disabled}
                onCheckedChange={enabled => props.onChange({ enabled })} />
            </div>
            {color.map(setting)}
          </AccordionContent>
        </AccordionItem>
        <AccordionItem value="alpha" disabled={disabled}>
          <AccordionTrigger ref={props.alphaTrigger}><span>透明度与轮廓{mark(changed(shape))}</span></AccordionTrigger>
          <AccordionContent className="space-y-4">{shape.map(setting)}</AccordionContent>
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
        {props.pendingAuto ? "载入素材后，「自动」才会按背景色选定方式，到时再微调参数。"
          : props.pendingTitle ? `载入素材后使用「${props.pendingTitle}」。` : "可以先选预设，载入素材后再看效果。"}
      </p>}
    </div>
  );
}
