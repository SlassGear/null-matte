import { Film, Pin } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Clip, Recipe } from "@/engine/types";
import { demoUrl, type Demo } from "@/lib/demos";
import { cn } from "@/lib/utils";

interface LibraryProps {
  clip: Clip | null;
  clips: Clip[];
  demos: Demo[];
  demoError: string;
  frame: number;
  playing: boolean;
  busy: boolean;
  recipe: Recipe | null;
  onClip(id: string): void;
  onDemo(demo: Demo): void;
  onSeek(index: number): void;
}

const demoGroups = [
  { id: "pixel", title: "像素图 · 硬边" },
  { id: "illustration", title: "插画特效 · 半透明" },
] as const;

export function Library(props: LibraryProps) {
  const { clip, playing, frame } = props;
  const [thumbs, setThumbs] = useState<{ id: string; urls: string[] }>();
  const current = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!clip) return;
    const urls = clip.frames.map(f => URL.createObjectURL(f.blob));
    setThumbs({ id: clip.id, urls });
    return () => urls.forEach(url => URL.revokeObjectURL(url));
  }, [clip]);
  useEffect(() => {
    if (!playing) current.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [frame, playing, clip]);
  const urls = thumbs?.id === clip?.id ? thumbs?.urls : undefined;
  return (
    <section className="min-w-0 space-y-4 p-4" aria-label="素材与示例">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">素材</h2>
        {clip && <Badge variant="secondary">{clip.frames.length} 帧</Badge>}
      </div>
      <Select value={clip?.id ?? ""} disabled={!props.clips.length || props.busy} onValueChange={props.onClip}>
        <SelectTrigger className="w-full" aria-label="选择素材"><SelectValue placeholder="未加载素材" /></SelectTrigger>
        <SelectContent>{props.clips.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
      </Select>
      <div aria-label="逐帧素材">
        {!clip && <p className="text-xs text-muted-foreground">载入素材后可逐帧选取和查看。</p>}
        {clip && <ScrollArea className="h-42 rounded-md border p-2 lg:h-66">
          <div className="grid grid-cols-3 gap-2 lg:grid-cols-2">
            {clip.frames.map((image, i) => (
              <button key={i} type="button" ref={i === frame ? current : undefined}
                aria-label={`选第 ${i + 1} 帧`} aria-current={i === frame ? "true" : undefined}
                title={image.name} onClick={() => props.onSeek(i)}
                className={cn("min-w-0 rounded-md border p-1 text-left focus-visible:outline-2 hover:bg-accent",
                  i === frame ? "border-primary bg-accent" : "border-border")}>
                <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-sm bg-muted">
                  {urls?.[i] && <img src={urls[i]} alt="" loading="lazy" decoding="async"
                    className="size-full object-contain" style={{ imageRendering: "pixelated" }} />}
                </div>
                <div className="flex items-center justify-between gap-0.5 pt-1 text-[10px] tabular-nums text-muted-foreground">
                  <span>F{String(i + 1).padStart(2, "0")}</span>
                  {props.recipe?.overrides[i] ? <Pin className="size-3" aria-label="单帧覆盖" /> : <span>{image.durationMs}ms</span>}
                </div>
              </button>
            ))}
          </div>
        </ScrollArea>}
      </div>
      <div className="space-y-2 border-t pt-3">
        <h3 className="text-sm font-medium">加载示例</h3>
        {props.demoError && <p className="text-xs text-muted-foreground">{props.demoError}</p>}
        {demoGroups.map(group => {
          // Anything not marked as an illustration is listed with the pixel examples.
          const list = props.demos.filter(d => (d.group === "illustration" ? "illustration" : "pixel") === group.id);
          return list.length > 0 && <div key={group.id} role="group" aria-label={group.title} className="space-y-2">
            <p className="text-[11px] text-muted-foreground">{group.title}</p>
            {list.map(demo => <button key={demo.id} type="button" disabled={props.busy}
              onClick={() => props.onDemo(demo)} aria-label={`加载 ${demo.title}`} title={demo.detail}
              className="flex w-full items-center gap-3 rounded-md border p-2 text-left hover:bg-accent focus-visible:outline-2 disabled:opacity-50">
              <img src={demoUrl(demo.poster)} alt="" width={48} height={36}
                className="h-9 w-12 shrink-0 rounded-sm bg-muted object-contain" />
              <div className="min-w-0">
                <div className="text-xs font-medium">{demo.title}</div>
                <div className="mt-0.5 flex items-center gap-1 text-[10px] tabular-nums text-muted-foreground">
                  <Film className="size-3" />{demo.frames.length} 帧 · {demo.width}×{demo.height}
                </div>
              </div>
            </button>)}
          </div>;
        })}
      </div>
    </section>
  );
}
