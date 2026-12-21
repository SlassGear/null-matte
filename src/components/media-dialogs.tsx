import { Check, Download, FileImage, FolderOpen, Upload } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { NullMatteScanner } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { pickedFrom, planImport, type ImportPlan, type Picked } from "@/engine/import-plan";
import { assertSize } from "@/engine/raster";
import type { Clip, Scale } from "@/engine/types";
import type { ExportKind } from "@/engine/worker-protocol";
import { hasFiles, picksFromDrop } from "@/lib/drop-files";
import { cn } from "@/lib/utils";

export interface Activity {
  kind: "import" | "export" | "demo";
  label: string;
  stage?: string;
  done: number;
  total: number;
}

export function WorkProgress({
  activity,
  cancel,
  floating = false,
}: {
  activity: Activity;
  cancel: () => void;
  floating?: boolean;
}) {
  const title = activity.stage || activity.label;
  const percent = activity.total > 0 ? (100 * activity.done) / activity.total : 0;
  return (
    <div
      role="status"
      data-slot="work-progress"
      className={cn(
        "flex items-center gap-3 rounded-md border bg-card/95 p-3 text-card-foreground backdrop-blur-sm",
        floating && "w-[min(22rem,calc(100vw-2rem))] border-[#22d3ee]/45 shadow-lg",
      )}
    >
      <div className="shrink-0 rounded border border-[#323946] bg-[#14171d] p-1">
        <NullMatteScanner scale={floating ? 2 : 1} />
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="block truncate text-xs font-medium">{title}</span>
            <span className="block font-mono text-[10px] tabular-nums text-muted-foreground">
              {activity.total > 0 ? `${activity.done} / ${activity.total}` : "SG-02 · SCANNING"}
            </span>
          </div>
          <Button size="sm" variant="outline" onClick={cancel}>取消</Button>
        </div>
        <Progress aria-label={title} value={percent} />
      </div>
    </div>
  );
}

interface ImportProps {
  open: boolean;
  onOpen(open: boolean): void;
  activity: Activity | null;
  error: string;
  hasClip: boolean;
  /** Files dropped elsewhere on the page; a new id replaces the selection. */
  incoming: { id: number; picks: Picked[] } | null;
  onClearError(): void;
  onCancel(): void;
  onImport(plan: ImportPlan, fps: number): Promise<boolean>;
}

const fpsText = (fps: number) => Math.abs(fps - Math.round(fps)) < 0.01 ? String(Math.round(fps)) : `约 ${Math.round(fps)}`;
const folderInput = { webkitdirectory: "", directory: "" } as Record<string, string>;

function describe(plan: ImportPlan) {
  const lines: string[] = [];
  const first = plan.media[0];
  if (plan.kind === "images") {
    const how = plan.manifest
      ? `按 ${plan.manifest.name} 排序${plan.manifest.fps ? `，${fpsText(plan.manifest.fps)} fps` : ""}` +
        (plan.manifest.loop === false ? "，不循环" : plan.manifest.loop ? "，循环" : "")
      : "按文件名排序";
    lines.push(`${plan.media.length} 张图片 · ${how}`);
  } else if (plan.kind === "still") lines.push(`1 张图片 · ${first.name}`);
  else if (plan.kind === "animated") lines.push(`${/\.gif$/i.test(first.name) ? "GIF" : "WebP"} · ${first.name}（动画保留原时长）`);
  else if (plan.kind === "zip") lines.push(`序列 ZIP · ${first.name}`);
  if (plan.options.name && plan.kind === "images") lines.push(`素材名：${plan.options.name}`);
  if (plan.recipe) lines.push(`配方：${plan.recipe.name}`);
  return lines;
}

export function ImportDialog(props: ImportProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const dirInput = useRef<HTMLInputElement>(null);
  const [picks, setPicks] = useState<Picked[]>([]);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [fps, setFps] = useState(24);
  const [hover, setHover] = useState(false);
  const importing = props.activity?.kind === "import";
  const { onClearError, incoming, hasClip } = props;

  const choose = useCallback((next: Picked[]) => {
    setPicks(next);
    setPlan(null);
    onClearError();
  }, [onClearError]);
  useEffect(() => { if (incoming) choose(incoming.picks); }, [incoming, choose]);
  useEffect(() => {
    if (!picks.length) { setPlan(null); return; }
    let live = true;
    void planImport(picks, hasClip).then(next => { if (live) setPlan(next); });
    return () => { live = false; };
  }, [picks, hasClip]);

  function openChange(open: boolean) {
    if (!open) { setPicks([]); setHover(false); }
    props.onOpen(open);
  }
  const fpsValid = fps >= 1 && fps <= 120;
  const ready = !!plan && !plan.blocking && (plan.media.length > 0 || !!plan.recipe) && (!plan.needsFps || fpsValid);
  const shownIgnored = plan?.ignored.slice(0, 4) ?? [];
  return <Dialog open={props.open} onOpenChange={openChange}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>导入素材</DialogTitle>
        <DialogDescription>图片（PNG、JPEG、WebP、GIF）、PNG 序列文件夹、序列 ZIP、动画 WebP / GIF，可附带配方 JSON。只在本机浏览器处理，不会上传。</DialogDescription>
      </DialogHeader>
      <div className={cn("rounded-md border border-dashed p-5 text-center", hover && "bg-accent")}
        onDragOver={e => { e.preventDefault(); if (!importing && hasFiles(e)) setHover(true); }}
        onDragLeave={() => setHover(false)} onDrop={e => {
          e.preventDefault();
          setHover(false);
          if (!importing) void picksFromDrop(e.dataTransfer).then(choose);
        }}>
        <input ref={fileInput} type="file" multiple aria-label="选择要导入的文件" className="sr-only" tabIndex={-1}
          accept=".png,.jpg,.jpeg,.webp,.gif,.zip,.json,image/png,image/jpeg,image/webp,image/gif,application/zip,application/json"
          onChange={e => { choose(pickedFrom(e.target.files ?? [])); e.currentTarget.value = ""; }} />
        <input ref={dirInput} type="file" aria-label="选择要导入的文件夹" className="sr-only" tabIndex={-1} {...folderInput}
          onChange={e => { choose(pickedFrom(e.target.files ?? [])); e.currentTarget.value = ""; }} />
        <div className="flex flex-wrap justify-center gap-2">
          <Button type="button" variant="outline" onClick={() => fileInput.current?.click()} disabled={importing}>
            <FileImage />选择文件
          </Button>
          <Button type="button" variant="outline" onClick={() => dirInput.current?.click()} disabled={importing}>
            <FolderOpen />选择文件夹
          </Button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">也可以把文件或整个文件夹拖进来。</p>
      </div>
      {picks.length > 0 && <div className="space-y-1.5 text-sm" role="group" aria-live="polite" aria-label="导入内容">
        {!plan ? <p className="text-muted-foreground">正在检查 {picks.length} 个文件…</p> : <>
          {describe(plan).map(line => <p key={line} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-emerald-600" />{line}</p>)}
          {plan.notes.map(line => <p key={line} className="text-xs text-muted-foreground">{line}</p>)}
          {plan.ignored.length > 0 && <p className="text-xs text-muted-foreground">
            已忽略 {plan.ignored.length} 个：{shownIgnored.map(i => `${i.name}（${i.reason}）`).join("、")}
            {plan.ignored.length > shownIgnored.length && " 等"}
          </p>}
          {plan.blocking && <p role="alert" className="text-sm text-destructive">{plan.blocking}</p>}
        </>}
      </div>}
      {plan?.needsFps && <div className="space-y-1">
        <Label htmlFor="import-fps">帧率（文件里没有时长时使用）</Label>
        <div className="flex items-center gap-2">
          <Input id="import-fps" type="number" min={1} max={120} className="max-w-24" value={fps || ""}
            disabled={importing} onChange={e => setFps(Number(e.target.value))} />
          <span className="text-xs text-muted-foreground">
            {fpsValid ? `fps · 每帧约 ${Math.round(1000 / fps)} ms` : "请输入 1–120"}
          </span>
        </div>
        {plan.kind === "zip" && <p className="text-xs text-muted-foreground">ZIP 内带 animation.json 时按其中的时长。</p>}
      </div>}
      {props.error && <p role="alert" className="text-sm text-destructive">{props.error}</p>}
      {importing && props.activity && <WorkProgress activity={props.activity} cancel={props.onCancel} />}
      <DialogFooter>
        <Button disabled={!ready || !!props.activity}
          onClick={() => plan && void props.onImport(plan, fps).then(ok => { if (ok) setPicks([]); })}><Upload />导入</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

interface ExportProps {
  open: boolean;
  onOpen(open: boolean): void;
  clip: Clip;
  frame: number;
  activity: Activity | null;
  error: string;
  onCancel(): void;
  onExport(kind: ExportKind, scale?: Scale): void;
}

export function ExportDialog(props: ExportProps) {
  const [format, setFormat] = useState<ExportKind>(props.clip.frames.length > 1 ? "webp" : "png");
  const [sizing, setSizing] = useState(false);
  const [width, setWidth] = useState(64);
  const [height, setHeight] = useState(64);
  const [filter, setFilter] = useState<Scale["filter"]>("nearest");
  const [hardAlpha, setHardAlpha] = useState(true);
  const exporting = props.activity?.kind === "export";
  let valid = true;
  if (sizing) {
    try { assertSize(width, height); } catch { valid = false; }
  }
  return <Dialog open={props.open} onOpenChange={props.onOpen}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>导出透明素材</DialogTitle>
        <DialogDescription>使用当前整段配方与单帧覆盖。棋盘格、对照线和缩放倍率不会写入文件。</DialogDescription>
      </DialogHeader>
      <div className="space-y-2">
        <Label htmlFor="export-format">格式</Label>
        <Select value={format} onValueChange={v => setFormat(v as ExportKind)} disabled={exporting}>
          <SelectTrigger id="export-format" className="w-full" aria-label="导出格式"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="webp">无损 WebP · 整段</SelectItem>
            <SelectItem value="zip">透明 PNG 序列 ZIP</SelectItem>
            <SelectItem value="png">透明 PNG · 第 {props.frame + 1} 帧</SelectItem>
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">序列 ZIP 包含 animation.json，保留每一帧的时长。</p>
      </div>
      <div className="space-y-3 rounded-md border p-3">
        <div className="flex items-center justify-between">
          <Label htmlFor="resize-enable">抠图后缩放</Label>
          <Switch id="resize-enable" checked={sizing} onCheckedChange={setSizing} disabled={exporting} />
        </div>
        {sizing ? <>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1"><Label htmlFor="target-width">目标宽度</Label>
              <Input id="target-width" type="number" min={1} max={8192} value={width || ""} disabled={exporting}
                onChange={e => setWidth(Number(e.target.value))} />
            </div>
            <div className="space-y-1"><Label htmlFor="target-height">目标高度</Label>
              <Input id="target-height" type="number" min={1} max={8192} value={height || ""} disabled={exporting}
                onChange={e => setHeight(Number(e.target.value))} />
            </div>
          </div>
          <Select value={filter} onValueChange={v => setFilter(v as Scale["filter"])} disabled={exporting}>
            <SelectTrigger aria-label="缩放算法" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="nearest">最近邻 · 保留硬像素</SelectItem>
              <SelectItem value="box">BOX · 区域平均</SelectItem></SelectContent>
          </Select>
          <Label><Switch checked={hardAlpha} onCheckedChange={setHardAlpha} disabled={exporting} />硬像素边缘（Alpha ≥ 128）</Label>
          <p className="text-xs text-muted-foreground">所有帧等比缩放居中，多余空间补透明像素。</p>
        </> : <p className="text-xs text-muted-foreground">保留原尺寸 {props.clip.width}×{props.clip.height} 和当前透明度。</p>}
      </div>
      {props.error && <p role="alert" className="text-sm text-destructive">{props.error}</p>}
      {!valid && <p role="alert" className="text-sm text-destructive">请输入有效的目标画布尺寸。</p>}
      {exporting && props.activity && <WorkProgress activity={props.activity} cancel={props.onCancel} />}
      <DialogFooter><Button disabled={!valid || !!props.activity} onClick={() =>
        props.onExport(format, sizing ? { width, height, filter, hardAlpha } : undefined)}><Download />下载成品</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
