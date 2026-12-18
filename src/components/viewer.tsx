import { ChevronLeft, ChevronRight, ChevronsLeftRight, Pause, Play, Upload } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Clip, Raster } from "@/engine/types";
import type { FramePreview } from "@/engine/worker-protocol";
import type { PlaybackBuffer } from "@/lib/buffered-playback";
import { demoUrl, type Demo } from "@/lib/demos";

export type PreviewView = "compare" | "original" | "result" | "alpha";
type Backdrop = "checker" | "black" | "white" | "gray";
const backdropLabels: Record<Backdrop, string> = {
  checker: "棋盘格", black: "纯黑", white: "纯白", gray: "中性灰",
};
const splitMin = 5, splitMax = 95;
function backdrop(context: CanvasRenderingContext2D, w: number, h: number, style: Backdrop) {
  context.fillStyle = style === "black" ? "#000" : style === "gray" ? "#737373" : "#fff";
  context.fillRect(0, 0, w, h);
  if (style !== "checker") return;
  const tile = Math.max(4, Math.round(Math.min(w, h) / 30));
  context.fillStyle = "#dedede";
  for (let y = 0; y < h; y += tile) for (let x = (y / tile % 2) * tile; x < w; x += 2 * tile) {
    context.fillRect(x, y, tile, tile);
  }
}

function blit(context: CanvasRenderingContext2D, scratch: HTMLCanvasElement, image: Raster) {
  const offscreen = scratch.getContext("2d");
  if (!offscreen) return;
  offscreen.putImageData(new ImageData(image.data, image.width, image.height), 0, 0);
  context.drawImage(scratch, 0, 0);
}

interface ViewerProps {
  clip: Clip | null;
  preview: FramePreview | null;
  previewFrame?: number;
  frame: number;
  totalMs: number;
  time: number;
  playing: boolean;
  loop: boolean;
  picking: boolean;
  busy: boolean;
  buffer: PlaybackBuffer | null;
  view: PreviewView;
  onView(view: PreviewView): void;
  onSeek(index: number): void;
  onPlay(): void;
  onLoop(loop: boolean): void;
  onPixel(x: number, y: number): void;
  onOpen(): void;
  onAdjustAlpha(): void;
  demos: Demo[];
  demoBusy: boolean;
  onDemo(demo: Demo): void;
}

export function Viewer(props: ViewerProps) {
  const { clip, preview, view } = props;
  const surface = useRef<HTMLCanvasElement>(null);
  const resultLayer = useRef<HTMLCanvasElement>(null);
  const dragPointer = useRef<number | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const scratch = useRef<HTMLCanvasElement | null>(null);
  const [background, setBackground] = useState<Backdrop>("checker");
  const [zoom, setZoom] = useState("fit");
  const [split, setSplit] = useState(50);
  const [available, setAvailable] = useState({ width: 320, height: 340 });
  useEffect(() => {
    if (!stage.current) return;
    const observer = new ResizeObserver(([entry]) => {
      setAvailable({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const canvas = surface.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context || !preview) return;
    const { width: w, height: h } = preview.raw;
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const keyed = "keyed" in preview ? preview.keyed : null;
    if (!scratch.current) scratch.current = document.createElement("canvas");
    if (scratch.current.width !== w) scratch.current.width = w;
    if (scratch.current.height !== h) scratch.current.height = h;
    if (view === "alpha" && keyed) {
      const rgba = new Uint8ClampedArray(keyed.data.length);
      for (let i = 0; i < rgba.length; i += 4) {
        rgba[i] = rgba[i + 1] = rgba[i + 2] = keyed.data[i + 3];
        rgba[i + 3] = 255;
      }
      context.putImageData(new ImageData(rgba, w, h), 0, 0);
      return;
    }
    backdrop(context, w, h, background);
    blit(context, scratch.current, view === "result" && keyed ? keyed : preview.raw);
    const layer = resultLayer.current;
    if (view !== "compare" || !layer || !keyed) return;
    const resultContext = layer.getContext("2d");
    if (!resultContext) return;
    if (layer.width !== w) layer.width = w;
    if (layer.height !== h) layer.height = h;
    backdrop(resultContext, w, h, background);
    blit(resultContext, scratch.current, keyed);
  }, [background, preview, view]);
  const w = preview?.raw.width ?? 1, h = preview?.raw.height ?? 1;
  const fit = Math.max(0.05, Math.min((available.width - 24) / w, (available.height - 24) / h, w <= 144 ? 4 : 1));
  const scale = zoom === "fit" ? fit : Number(zoom);
  const comparing = view === "compare" && !props.picking;
  function splitAt(canvas: HTMLCanvasElement, x: number) {
    const rect = canvas.getBoundingClientRect();
    const percent = Math.round((x - rect.left) * 100 / rect.width);
    setSplit(Math.min(splitMax, Math.max(splitMin, percent)));
  }
  const n = clip?.frames.length ?? 0;
  return (
    <section aria-label="动画监看" className="min-w-0 space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0"><h2 className="text-sm font-semibold">监看</h2>
          <p className="truncate text-xs text-muted-foreground">{clip?.name ?? "导入素材或加载示例"}</p>
        </div>
        {clip && <Badge variant="outline" className="tabular-nums">{clip.width} × {clip.height} px</Badge>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs value={view} onValueChange={v => props.onView(v as PreviewView)}>
          <TabsList aria-label="预览视图">
            <TabsTrigger value="compare">对照</TabsTrigger>
            <TabsTrigger value="original">原图</TabsTrigger>
            <TabsTrigger value="result">结果</TabsTrigger>
            <TabsTrigger value="alpha">Alpha</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="flex flex-wrap items-center gap-2">
          {view === "alpha" && clip && <Button size="sm" variant="outline" onClick={props.onAdjustAlpha}>调透明度</Button>}
          <Select value={background} onValueChange={v => setBackground(v as Backdrop)}>
            <SelectTrigger size="sm" aria-label="预览背景"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(backdropLabels).map(([value, label]) =>
              <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={zoom} onValueChange={setZoom}>
            <SelectTrigger size="sm" aria-label="预览倍率"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="fit">适合</SelectItem>
              <SelectItem value="0.5">50%</SelectItem>
              <SelectItem value="1">100%</SelectItem>
              <SelectItem value="2">200%</SelectItem>
              <SelectItem value="4">400%</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <div ref={stage} className="relative h-[min(52dvh,25rem)] min-h-54 overflow-auto rounded-md border bg-muted/40 xl:h-[min(62dvh,38rem)]">
        {preview ? <div className="grid min-h-full min-w-full place-items-center p-3" style={{ width: Math.max(available.width, w * scale + 24), height: Math.max(available.height, h * scale + 24) }}>
          <div className="relative" style={{ width: Math.max(1, w * scale), height: Math.max(1, h * scale) }}>
            <canvas ref={surface} aria-label="当前帧预览"
              className={props.picking ? "size-full cursor-crosshair" :
                comparing ? "size-full touch-pan-y cursor-ew-resize select-none" : "size-full"}
              style={{ imageRendering: "pixelated" }}
              onPointerDown={event => {
                if (!event.isPrimary || event.button !== 0) return;
                const canvas = event.currentTarget;
                if (props.picking) {
                  const rect = canvas.getBoundingClientRect();
                  props.onPixel(
                    Math.min(w - 1, Math.max(0, Math.floor((event.clientX - rect.left) * w / rect.width))),
                    Math.min(h - 1, Math.max(0, Math.floor((event.clientY - rect.top) * h / rect.height))),
                  );
                } else if (comparing) {
                  dragPointer.current = event.pointerId;
                  canvas.setPointerCapture(event.pointerId);
                  splitAt(canvas, event.clientX);
                }
              }}
              onPointerMove={event => {
                if (comparing && dragPointer.current === event.pointerId) splitAt(event.currentTarget, event.clientX);
              }}
              onLostPointerCapture={event => {
                if (dragPointer.current === event.pointerId) dragPointer.current = null;
              }} />
            {view === "compare" && <canvas ref={resultLayer} aria-hidden="true" className="pointer-events-none absolute inset-0 size-full"
              style={{ clipPath: `inset(0 0 0 ${split}%)`, imageRendering: "pixelated" }} />}
            {comparing && <div className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-neutral-500"
              style={{ left: `${split}%` }}>
              <div role="slider" tabIndex={0} aria-label="对照分割线" aria-valuemin={splitMin} aria-valuemax={splitMax}
                aria-valuenow={split} aria-valuetext={`原图占 ${split}%`}
                onKeyDown={event => {
                  const step = event.shiftKey ? 10 : 2;
                  const next = event.key === "ArrowLeft" ? split - step : event.key === "ArrowRight" ? split + step
                    : event.key === "Home" ? splitMin : event.key === "End" ? splitMax : null;
                  if (next === null) return;
                  event.preventDefault();
                  setSplit(Math.min(splitMax, Math.max(splitMin, next)));
                }}
                className="absolute top-1/2 left-1/2 grid size-7 -translate-1/2 place-items-center rounded-full border bg-background text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
                <ChevronsLeftRight className="size-4" />
              </div>
            </div>}
          </div>
        </div> : <div className="grid h-full w-full place-items-center p-6">
          {clip ? <p className="text-sm text-muted-foreground">正在准备当前帧…</p> :
          <div className="max-w-md space-y-4 text-center text-sm">
            <div className="space-y-1">
              <p className="font-medium">导入绿幕或洋红底的图片、序列帧</p>
              <p className="text-xs text-muted-foreground">选好抠图方式，左右拖动对照线检查边缘，然后导出透明 PNG 或 WebP。</p>
            </div>
            <Button onClick={props.onOpen}><Upload />导入素材</Button>
            <p className="text-xs text-muted-foreground">也可以把文件或整个文件夹拖进页面。</p>
            {props.demos.length > 0 && <div className="space-y-2 border-t pt-3">
              <p className="text-xs text-muted-foreground">没有素材？先试试示例：</p>
              <div className="flex flex-wrap justify-center gap-2">
                {props.demos.map(demo => <Button key={demo.id} variant="outline" size="sm" disabled={props.demoBusy}
                  onClick={() => props.onDemo(demo)} aria-label={`试用示例 ${demo.title}`}>
                  <img src={demoUrl(demo.poster)} alt="" className="size-5 rounded-sm object-contain" />{demo.title}
                </Button>)}
              </div>
            </div>}
          </div>}
        </div>}
        {preview && view === "compare" && <div className="pointer-events-none absolute inset-x-2 top-2 flex justify-between">
          <Badge variant="secondary">原图</Badge><Badge variant="secondary">结果</Badge>
        </div>}
        {props.picking && <Badge role="status" className="pointer-events-none absolute bottom-2 left-2">点选画面上的幕布像素 · Esc 取消</Badge>}
      </div>
      {view === "compare" && preview && <p className="text-xs text-muted-foreground">左右拖动画面中的竖线，对比原图和结果。</p>}
      <div className="flex flex-wrap items-center gap-2 border-t pt-3">
        <Button variant="outline" size="icon-sm" aria-label="上一帧" disabled={props.frame < 1 || !n}
          onClick={() => props.onSeek(props.frame - 1)}><ChevronLeft /></Button>
        <Button size="icon-sm" aria-label={props.playing ? "暂停" : "播放"} disabled={n < 2} onClick={props.onPlay}>
          {props.playing ? <Pause /> : <Play />}
        </Button>
        <Button variant="outline" size="icon-sm" aria-label="下一帧" disabled={props.frame >= n - 1}
          onClick={() => props.onSeek(props.frame + 1)}><ChevronRight /></Button>
        <div className="min-w-24 flex-1">
          <Slider aria-label="选帧" min={1} max={Math.max(2, n)} value={[props.frame + 1]} disabled={n < 2}
            onValueChange={([v]) => props.onSeek(v - 1)} />
        </div>
        <span className="text-xs tabular-nums text-muted-foreground">{n ? `${props.frame + 1} / ${n}` : "—"}</span>
        <Label className="text-xs"><Switch checked={props.loop} onCheckedChange={props.onLoop} disabled={!n} />循环</Label>
      </div>
      <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
        <span>{clip ? `${props.time} ms / ${props.totalMs} ms` : "Space 播放 · ← → 切帧"}</span>
        <span role="status">{props.buffer ? `缓冲预览 ${props.buffer.ready} / ${props.buffer.total}`
          : props.busy ? `处理第 ${props.frame + 1} 帧…` : preview && "keyed" in preview && props.previewFrame === props.frame
          ? `透明 ${(100 * preview.transparent / preview.pixels).toFixed(1)}% · 半透明 ${(100 * preview.partial / preview.pixels).toFixed(1)}%` : ""}</span>
      </div>
    </section>
  );
}
