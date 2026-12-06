import { Download, FolderOpen, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { assertSize } from "@/engine/raster";
import type { Clip, Scale } from "@/engine/types";
import type { ExportKind } from "@/engine/worker-protocol";
import { cn } from "@/lib/utils";

export interface Activity {
  kind: "import" | "export" | "demo";
  label: string;
  done: number;
  total: number;
}

export function WorkProgress({ activity, cancel }: { activity: Activity; cancel: () => void }) {
  return <div className="space-y-2 rounded-md border p-3" role="status">
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs">{activity.label} {activity.total > 0 && `${activity.done}/${activity.total}`}</span>
      <Button size="sm" variant="outline" onClick={cancel}>取消</Button>
    </div>
    <Progress aria-label={activity.label} value={activity.total ? 100 * activity.done / activity.total : 0} />
  </div>;
}

interface ImportProps {
  open: boolean;
  onOpen(open: boolean): void;
  activity: Activity | null;
  error: string;
  onCancel(): void;
  onImport(files: File[], fps: number): Promise<boolean>;
}

export function ImportDialog(props: ImportProps) {
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [fps, setFps] = useState(24);
  const [hover, setHover] = useState(false);
  const importing = props.activity?.kind === "import";
  return <Dialog open={props.open} onOpenChange={props.onOpen}>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>导入素材与配方</DialogTitle>
        <DialogDescription>选择静图、PNG 序列／ZIP、动画 WebP 或配方 JSON。文件留在浏览器内。</DialogDescription>
      </DialogHeader>
      <div className={cn("rounded-md border border-dashed p-5 text-center", hover && "bg-accent")}
        onDragOver={e => { e.preventDefault(); if (!importing) setHover(true); }}
        onDragLeave={() => setHover(false)} onDrop={e => {
          e.preventDefault();
          setHover(false);
          if (!importing) setFiles(Array.from(e.dataTransfer.files));
        }}>
        <input ref={input} type="file" multiple aria-label="选择要导入的文件" className="sr-only" tabIndex={-1}
          accept=".png,.jpg,.jpeg,.webp,.zip,.json,image/png,image/jpeg,image/webp,application/zip"
          onChange={e => { setFiles(Array.from(e.target.files ?? [])); e.currentTarget.value = ""; }} />
        <Button type="button" variant="outline" onClick={() => input.current?.click()} disabled={importing}>
          <FolderOpen />选择文件
        </Button>
        <p className="mt-2 text-xs text-muted-foreground">
          {files.length ? `已选择 ${files.length} 个文件 · ${files[0].name}` : "也可以拖入这个区域。"}
        </p>
      </div>
      <div className="space-y-1">
        <Label htmlFor="import-fps">无时序时的帧率</Label>
        <Input id="import-fps" type="number" min={1} max={120} className="max-w-28" value={fps || ""}
          disabled={importing} onChange={e => setFps(Number(e.target.value))} />
        <p className="text-xs text-muted-foreground">已有 WebP 或 ZIP 时序时原样保留。多张图片必须同尺寸。</p>
      </div>
      {props.error && <p role="alert" className="text-sm text-destructive">{props.error}</p>}
      {importing && props.activity && <WorkProgress activity={props.activity} cancel={props.onCancel} />}
      <DialogFooter>
        <Button disabled={!files.length || !!props.activity || fps < 1 || fps > 120}
          onClick={() => void props.onImport(files, fps).then(ok => { if (ok) setFiles([]); })}><Upload />导入</Button>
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
