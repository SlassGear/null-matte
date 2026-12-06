import { Crosshair, Pin, Plus, RotateCcw } from "lucide-react";
import { useId, useState, type Ref } from "react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { alphaFields, asHex, fields, parseHex, type Field } from "@/engine/key.js";
import { presets, type Preset } from "@/engine/recipes";
import type { Settings } from "@/engine/types";

const labels: Record<Field["key"], string> = {
  hue: "色相容差", sat: "最低饱和度", value: "最低亮度", soft: "过渡柔度",
  unmix: "幕布反混合", spill: "补色抑制", black: "Alpha 黑场", white: "Alpha 白场",
  gamma: "Alpha 伽马", grow: "边缘扩张", feather: "边缘羽化",
};

const basicFields = fields.filter(f => f.key === "hue" || f.key === "soft");
const chromaFields = fields.filter(f => f.key !== "hue" && f.key !== "soft");
export type AdvancedGroup = "" | "chroma" | "alpha";

export interface SettingsPanelProps {
  settings: Settings;
  disabled: boolean;
  hasClip: boolean;
  pinned: boolean;
  picking: boolean;
  canSample: boolean;
  custom: Preset[];
  pendingTitle?: string;
  advancedGroup: AdvancedGroup;
  alphaTrigger: Ref<HTMLButtonElement>;
  onAdvancedChange: (group: AdvancedGroup) => void;
  onChange: (patch: Partial<Settings>) => void;
  onPreset: (preset: Preset) => void;
  onSavePreset: (name: string) => void;
  onPin: () => void;
  onReset: () => void;
  onPick: () => void;
  onEstimate: () => void;
}

export function PresetPicker({ custom, onPreset, pendingTitle, compact }: Pick<SettingsPanelProps,
  "custom" | "onPreset" | "pendingTitle"> & { compact?: boolean }) {
  return (
    <Select value="" onValueChange={value => {
      const choice = presets.find(p => p.id === value) ?? custom.find(p => p.id === value);
      if (choice) onPreset(choice);
    }}>
      <SelectTrigger aria-label="选择处理预设" size={compact ? "sm" : "default"} className={compact ? undefined : "w-full"}>
        <SelectValue placeholder={pendingTitle ?? (compact ? "预设" : "应用预设")} />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectLabel>内置配方</SelectLabel>
          {presets.map(p => <SelectItem key={p.id} value={p.id} title={p.detail}>{p.title}</SelectItem>)}
        </SelectGroup>
        {custom.length > 0 && <SelectGroup>
          <SelectLabel>我的预设</SelectLabel>
          {custom.map(p => <SelectItem key={p.id} value={p.id}>{p.title}</SelectItem>)}
        </SelectGroup>}
      </SelectContent>
    </Select>
  );
}

export function PickColorButton({ picking, canSample, onPick }: Pick<SettingsPanelProps, "picking" | "canSample" | "onPick">) {
  return (
    <Button size="sm" variant={picking ? "default" : "outline"} aria-pressed={picking}
      onClick={onPick} disabled={!canSample && !picking}><Crosshair />画面取色</Button>
  );
}

export function SettingsPanel(props: SettingsPanelProps) {
  const { settings, disabled } = props;
  const id = useId();
  const [saveOpen, setSaveOpen] = useState(false);
  const [name, setName] = useState("");
  const setting = (f: Field) => {
    const value = settings[f.key];
    return (
      <div key={f.key} className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label id={id + f.key} title={f.hint} className="text-xs">{labels[f.key]}</Label>
          <output className="text-xs tabular-nums text-muted-foreground">
            {f.digits == null ? value : value.toFixed(f.digits)}{f.unit === "px" ? " px" : f.unit}
          </output>
        </div>
        <Slider aria-labelledby={id + f.key} value={[value]} min={f.min} max={f.max} step={f.step}
          disabled={disabled} onValueChange={([v]) => props.onChange({ [f.key]: v })} />
      </div>
    );
  };
  return (
    <div className="space-y-5 p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">基础参数</h2>
        <Button size="sm" variant="ghost" onClick={props.onReset} disabled={disabled}>
          <RotateCcw /> 还原
        </Button>
      </div>
      <section className="space-y-3" aria-label="处理预设">
        <Label>处理预设</Label>
        <div className="flex items-center gap-2">
          <PresetPicker custom={props.custom} onPreset={props.onPreset} pendingTitle={props.pendingTitle} />
          <Button variant="outline" size="icon" aria-label="保存为自定义预设" title="保存为自定义预设"
            onClick={() => { setName(""); setSaveOpen(true); }} disabled={disabled}><Plus /></Button>
        </div>
      </section>
      <Separator />
      <section className="space-y-3" aria-label="目标底色">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor={id + "enabled"}>启用色键</Label>
          <Switch id={id + "enabled"} checked={settings.enabled} disabled={disabled}
            onCheckedChange={enabled => props.onChange({ enabled })} />
        </div>
        <div className="flex items-center gap-2">
          <Input type="color" aria-label="选择幕布色" className="w-11 shrink-0 px-1.5" value={settings.color}
            disabled={disabled} onChange={e => props.onChange({ color: e.target.value, enabled: true })} />
          <Input aria-label="幕布十六进制色值" className="font-mono uppercase" maxLength={7} key={settings.color}
            disabled={disabled} defaultValue={settings.color}
            onBlur={event => {
              const color = parseHex(event.target.value);
              if (color) props.onChange({ color: asHex(color), enabled: true });
              else event.target.value = settings.color;
            }}
            onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <PickColorButton picking={props.picking} canSample={props.canSample} onPick={props.onPick} />
          <Button size="sm" variant="outline" onClick={props.onEstimate} disabled={!props.canSample}>边缘估色</Button>
        </div>
      </section>
      <Separator />
      <section className="space-y-3" aria-label="色键与边缘">
        <h3 className="text-sm font-medium">色键与边缘</h3>
        {basicFields.map(setting)}
      </section>
      <Separator />
      <section className="space-y-2" aria-label="逐帧配方">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium">配方作用范围</h3>
          <Badge variant="secondary">{!props.hasClip ? "待载入" : props.pinned ? "当前帧" : "整段"}</Badge>
        </div>
        {props.hasClip ? <>
          <Button size="sm" className="w-full" variant={props.pinned ? "secondary" : "outline"}
            onClick={props.onPin}><Pin />{props.pinned ? "恢复整段配方" : "给当前帧单独调参"}</Button>
          <p className="text-xs text-muted-foreground">{props.pinned ? "此处的调整只应用到当前帧。" : "整段默认共用参数，已有的单帧覆盖不变。"}</p>
        </> : <p className="text-xs text-muted-foreground">
          {props.pendingTitle ? "载入素材后将这套设置用作整段配方。" : "可以先选预设，载入素材后再预览效果。"}
        </p>}
      </section>
      <Separator />
      <section aria-label="高级设置">
        <h3 className="text-xs font-medium text-muted-foreground">高级设置</h3>
        <Accordion type="single" collapsible value={props.advancedGroup}
          onValueChange={value => props.onAdvancedChange(value === "chroma" || value === "alpha" ? value : "")}>
          <AccordionItem value="chroma" disabled={disabled}>
            <AccordionTrigger>色域与去溢色</AccordionTrigger>
            <AccordionContent className="space-y-3">{chromaFields.map(setting)}</AccordionContent>
          </AccordionItem>
          <AccordionItem value="alpha" disabled={disabled}>
            <AccordionTrigger ref={props.alphaTrigger}>透明度与形状</AccordionTrigger>
            <AccordionContent className="space-y-3">{alphaFields.map(setting)}</AccordionContent>
          </AccordionItem>
        </Accordion>
      </section>
      <Dialog open={saveOpen} onOpenChange={setSaveOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>保存处理预设</DialogTitle>
            <DialogDescription>只保存当前参数，不包含素材或其他帧的覆盖设置。</DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={e => {
            e.preventDefault();
            if (!name.trim()) return;
            props.onSavePreset(name.trim());
            setSaveOpen(false);
          }}>
            <div className="space-y-2"><Label htmlFor={id + "preset-name"}>预设名称</Label>
              <Input id={id + "preset-name"} value={name} maxLength={50} onChange={e => setName(e.target.value)} required />
            </div>
            <DialogFooter><Button type="submit" disabled={!name.trim()}>保存预设</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
