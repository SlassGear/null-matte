import { Download, FileJson, Moon, SlidersHorizontal, Sun, Upload } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Library } from "@/components/library";
import { ExportDialog, ImportDialog, WorkProgress, type Activity } from "@/components/media-dialogs";
import { PickColorButton, PresetPicker, SettingsPanel, type AdvancedGroup, type SettingsPanelProps } from "@/components/settings-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Viewer, type PreviewView } from "@/components/viewer";
import { asHex, defaults, estimateBorder } from "@/engine/key.js";
import { exportRecipe, importRecipe, initialRecipe, normalize, parseRecipe, settingsForPreset, type Preset } from "@/engine/recipes";
import { offsets } from "@/engine/timeline";
import type { Clip, Recipe, Scale, Settings } from "@/engine/types";
import type { ExportKind, FramePreview, PreviewRequest } from "@/engine/worker-protocol";
import { BufferedPlayback, type PlaybackBuffer } from "@/lib/buffered-playback";
import { getDemos, loadDemo, type Demo } from "@/lib/demos";
import { Processor } from "@/lib/worker-client";

const storagePrefix = "sequence-frame-keyer/v1/";
const desktopBreakpoint = "(min-width: 64rem)";
const settingsPanelId = "key-settings";

function subscribeDesktop(change: () => void) {
  const media = window.matchMedia(desktopBreakpoint);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}
function isDesktop() {
  return window.matchMedia(desktopBreakpoint).matches;
}

function readStored<T>(key: string, initial: T): T {
  try { return JSON.parse(localStorage.getItem(storagePrefix + key) ?? "null") as T ?? initial; }
  catch { return initial; }
}
function store(key: string, value: unknown) {
  try { localStorage.setItem(storagePrefix + key, JSON.stringify(value)); }
  catch { /* Recipes can still be downloaded if browser storage is unavailable. */ }
}
function download(blob: Blob, name: string) {
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
function filename(clip: Clip) {
  const safe = Array.from(clip.name, c => c.charCodeAt(0) < 32 ? "-" : c).join("");
  return safe.replace(/\.(png|jpe?g|webp|zip)$/i, "").replace(/[\\/:*?"<>|]/g, "-").trim() || "sequence";
}
function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

// Interactive seeks and edits replace queued work. Playback keeps its own ordered buffer.
class LatestPreview {
  private processor = new Processor();
  private next: { job: PreviewRequest; done: (preview: FramePreview) => void; error: (reason: unknown) => void } | undefined;
  private running = false;
  private closed = false;

  submit(job: PreviewRequest, done: (preview: FramePreview) => void, error: (reason: unknown) => void) {
    this.next = { job, done, error };
    if (!this.running) void this.drain();
  }

  private async drain() {
    this.running = true;
    while (!this.closed && this.next) {
      const request = this.next;
      this.next = undefined;
      try { request.done(await this.processor.request<"preview">(request.job)); }
      catch (error) { if (!this.closed) request.error(error); }
    }
    this.running = false;
  }

  close() { this.closed = true; this.next = undefined; this.processor.close(); }
}

interface Rendered { clip: string; index: number; settings: Settings | null; preview: FramePreview }
interface Task { stop(): void }
interface RecipeState {
  recipes: Record<string, Recipe>;
  draft: { preset: Preset; changes: Partial<Settings> } | null;
}

export default function App() {
  const [clips, setClips] = useState<Clip[]>([]);
  const [selected, setSelected] = useState("");
  const clip = clips.find(c => c.id === selected) ?? null;
  const [{ recipes, draft }, setRecipeState] = useState<RecipeState>(() => ({
    recipes: readStored("recipes", {}),
    draft: null,
  }));
  const [custom, setCustom] = useState(() => readStored<Preset[]>("presets", []));
  const [dark, setDark] = useState(() => readStored("dark", false));
  const [demos, setDemos] = useState<Demo[]>([]);
  const [demoError, setDemoError] = useState("");
  const [index, setIndex] = useState(0);
  const [loop, setLoop] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [view, setView] = useState<PreviewView>("compare");
  const [buffer, setBuffer] = useState<PlaybackBuffer | null>(null);
  const [picking, setPicking] = useState(false);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [advancedGroup, setAdvancedGroup] = useState<AdvancedGroup>("");
  const desktop = useSyncExternalStore(subscribeDesktop, isDesktop);
  const panelToggle = useRef<HTMLButtonElement>(null);
  const panelScroll = useRef<HTMLDivElement>(null);
  const alphaTrigger = useRef<HTMLButtonElement>(null);
  const [rendered, setRendered] = useState<Rendered>();
  const task = useRef<Task | null>(null);
  const previewer = useRef<LatestPreview | null>(null);
  const playback = useRef<BufferedPlayback | null>(null);
  const firstLink = useRef(false);
  const recipe = useMemo(() => clip ? recipes[clip.id] ?? initialRecipe(clip) : null, [clip, recipes]);
  const settings = useMemo(
    () => recipe?.overrides[index] ?? recipe?.shared ??
      (draft ? normalize(draft.changes, draft.preset.settings) : defaults(null)),
    [draft, index, recipe],
  );
  const timeline = useMemo(() => clip ? offsets(clip.frames.map(f => f.durationMs)) : [0], [clip]);
  const totalMs = timeline[timeline.length - 1];
  const previewSettings = view === "original" ? null : settings;
  const candidate = rendered?.clip === clip?.id ? rendered?.preview : undefined;
  const preview = candidate && (view === "original" || "keyed" in candidate) ? candidate : null;
  const ready = !!preview && rendered?.index === index && rendered?.settings === previewSettings;
  const canSample = !!preview && ready;

  const stopPlayback = useCallback(() => {
    playback.current?.close();
    playback.current = null;
    setPlaying(false);
    setBuffer(null);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void getDemos(controller.signal).then(setDemos).catch(reason => {
      if (!controller.signal.aborted) setDemoError(errorText(reason));
    });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    store("dark", dark);
  }, [dark]);
  useEffect(() => { store("recipes", recipes); }, [recipes]);
  useEffect(() => { store("presets", custom); }, [custom]);
  useEffect(() => {
    const runner = new LatestPreview();
    previewer.current = runner;
    return () => { runner.close(); playback.current?.close(); task.current?.stop(); };
  }, []);
  useEffect(() => {
    const frame = clip?.frames[index];
    if (playing || ready || !clip || !frame || !previewer.current) return;
    let live = true;
    previewer.current.submit({ kind: "preview", frame, settings: previewSettings },
      result => {
        if (live && !playback.current) setRendered({ clip: clip.id, index, settings: previewSettings, preview: result });
      },
      reason => { if (live && !playback.current) setError(errorText(reason)); });
    return () => { live = false; };
  }, [clip, index, playing, previewSettings, ready]);

  const selectClip = useCallback((next: Clip, frame = 0, imported?: Recipe) => {
    setClips(values => values.some(c => c.id === next.id)
      ? values.map(c => c.id === next.id ? next : c) : [...values, next]);
    setSelected(next.id);
    setIndex(Math.max(0, Math.min(next.frames.length - 1, frame)));
    stopPlayback();
    setPicking(false);
    setLoop(next.loop);
    if (next.id !== selected) setAdvancedGroup("");
    setRecipeState(prior => {
      if (!imported && !prior.draft) return prior;
      const current = prior.recipes[next.id] ?? initialRecipe(next);
      const applied = imported ?? (prior.draft ? {
        ...current,
        shared: normalize(prior.draft.changes, settingsForPreset(prior.draft.preset, next.screen)),
      } : current);
      return { draft: null, recipes: { ...prior.recipes, [next.id]: applied } };
    });
  }, [selected, stopPlayback]);

  const cancel = useCallback(() => {
    task.current?.stop();
    task.current = null;
    setActivity(null);
    setNotice("已取消，当前素材没有改变。");
  }, []);

  const loadExample = useCallback(async (demo: Demo, frame = 0) => {
    if (task.current) return;
    const controller = new AbortController();
    const active = { stop: () => controller.abort() };
    task.current = active;
    stopPlayback();
    setError("");
    setActivity({ kind: "demo", label: "读取示例", done: 0, total: demo.frames.length });
    try {
      const next = await loadDemo(demo, controller.signal, (done, total) => {
        if (task.current === active) setActivity({ kind: "demo", label: "读取示例", done, total });
      });
      if (task.current !== active) return;
      selectClip(next, frame);
      setNotice(`示例已加载 · ${demo.detail}`);
      history.replaceState(null, "", "#demo=" + encodeURIComponent(demo.id) + "&frame=" + (frame + 1));
    } catch (reason) {
      if (task.current === active) setError(errorText(reason));
    } finally {
      if (task.current === active) { task.current = null; setActivity(null); }
    }
  }, [selectClip, stopPlayback]);

  useEffect(() => {
    if (firstLink.current || !demos.length) return;
    firstLink.current = true;
    const hash = new URLSearchParams(location.hash.slice(1));
    const demo = demos.find(d => d.id === (hash.get("demo") ?? hash.get("preset")));
    if (demo) {
      const frame = Number(hash.get("frame") ?? "1");
      void loadExample(demo, Number.isInteger(frame) ? Math.max(0, frame - 1) : 0);
    }
  }, [demos, loadExample]);

  const seek = useCallback((i: number) => {
    if (!clip) return;
    stopPlayback();
    setIndex(Math.min(clip.frames.length - 1, Math.max(0, i)));
    setPicking(false);
  }, [clip, stopPlayback]);

  const startPlayback = useCallback((first: number, mode: PreviewView) => {
    if (!clip || !recipe || clip.frames.length < 2) return;
    stopPlayback();
    setPicking(false);
    setError("");
    const original = mode === "original";
    const settingsAt = (i: number) => original ? null : recipe.overrides[i] ?? recipe.shared;
    const matching = rendered?.clip === clip.id && rendered.index === first ? rendered : undefined;
    const seed = matching && (original || matching.settings === settingsAt(first))
      ? original ? { raw: matching.preview.raw } : matching.preview
      : undefined;
    try {
      const active = new BufferedPlayback({
        clip, first, loop, original, settings: settingsAt,
        present: (i, result) => {
          setIndex(i);
          setRendered({ clip: clip.id, index: i, settings: settingsAt(i), preview: result });
        },
        buffering: setBuffer,
        ended: error => {
          if (playback.current !== active) return;
          stopPlayback();
          if (error !== undefined) setError(errorText(error));
        },
      });
      playback.current = active;
      setPlaying(true);
      active.start(seed);
    } catch (error) {
      stopPlayback();
      setError(errorText(error));
    }
  }, [clip, loop, recipe, rendered, stopPlayback]);

  const togglePlay = useCallback(() => {
    if (playing) { stopPlayback(); return; }
    const first = !loop && index === (clip?.frames.length ?? 0) - 1 ? 0 : index;
    startPlayback(first, view);
  }, [clip, index, loop, playing, startPlayback, stopPlayback, view]);

  function changeView(next: PreviewView) {
    setView(next);
    if (playing && (view === "original") !== (next === "original")) startPlayback(index, next);
  }

  function changeLoop(next: boolean) {
    setLoop(next);
    playback.current?.setLoop(next);
  }

  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (e.key === "Escape") { setPicking(false); return; }
      if (!clip || e.defaultPrevented || importOpen || exportOpen || (!desktop && panelOpen) ||
          (e.target instanceof HTMLElement && e.target.closest("button,input,select,textarea,[role=slider],[contenteditable]")) ||
          document.querySelector('[data-slot="dialog-content"][data-state="open"]')) return;
      if (e.code === "Space") { e.preventDefault(); togglePlay(); }
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        seek(index + (e.key === "ArrowRight" ? 1 : -1));
      }
    }
    addEventListener("keydown", shortcut);
    return () => removeEventListener("keydown", shortcut);
  }, [clip, desktop, exportOpen, importOpen, index, panelOpen, seek, togglePlay]);

  function revealAlphaControls() {
    const trigger = alphaTrigger.current;
    const scroller = panelScroll.current;
    if (!trigger || !scroller) return false;
    // Scroll the settings, not the page the user is monitoring.
    scroller.scrollTop += trigger.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    trigger.focus({ preventScroll: true });
    return true;
  }
  function openPanel(group?: AdvancedGroup) {
    setPicking(false);
    setPanelOpen(true);
    if (group) setAdvancedGroup(group);
    if (desktop) {
      if (group === "alpha") requestAnimationFrame(revealAlphaControls);
      else if (!panelOpen) requestAnimationFrame(() => panelToggle.current?.focus({ preventScroll: true }));
    }
  }
  function closePanel() {
    setPanelOpen(false);
    setAdvancedGroup("");
  }
  function togglePicking() {
    if (picking) { setPicking(false); return; }
    if (!canSample) return;
    stopPlayback();
    if (!desktop && panelOpen) closePanel();
    setPicking(true);
  }

  function mutateRecipe(update: (prior: Recipe) => Recipe) {
    if (!clip) return;
    stopPlayback();
    setRecipeState(prior => ({
      ...prior,
      recipes: { ...prior.recipes, [clip.id]: update(prior.recipes[clip.id] ?? initialRecipe(clip)) },
    }));
  }
  function addSettings(patch: Partial<Settings>) {
    if (!clip) {
      setRecipeState(prior => prior.draft ? {
        ...prior, draft: { ...prior.draft, changes: { ...prior.draft.changes, ...patch } },
      } : prior);
      return;
    }
    mutateRecipe(prior => {
      const pinned = prior.overrides[index];
      const next = normalize(patch, pinned ?? prior.shared);
      return pinned ? { ...prior, overrides: { ...prior.overrides, [index]: next } } : { ...prior, shared: next };
    });
  }
  function pin() {
    mutateRecipe(prior => {
      const overrides = { ...prior.overrides };
      if (overrides[index]) delete overrides[index];
      else overrides[index] = { ...prior.shared };
      return { ...prior, overrides };
    });
  }
  function reset() {
    if (!clip) {
      setRecipeState(prior => ({ ...prior, draft: null }));
      setAdvancedGroup("");
      setNotice("已清除待用预设。");
      return;
    }
    if (recipe?.overrides[index]) pin();
    else mutateRecipe(prior => ({ ...prior, shared: initialRecipe(clip).shared }));
  }
  function usePreset(preset: Preset) {
    if (clip) {
      addSettings(settingsForPreset(preset, clip.screen));
      setNotice(`已应用预设 · ${preset.title}`);
    } else {
      setRecipeState(prior => ({ ...prior, draft: { preset, changes: {} } }));
      setNotice(`已预选 · ${preset.title}，载入素材后应用。`);
    }
    openPanel();
  }
  function sample(color: string | null) {
    setPicking(false);
    if (!color) { setNotice("没有采到不透明像素，请换个位置取色。"); return; }
    addSettings({ color, enabled: true });
    setNotice(`目标底色已设为 ${color.toUpperCase()}。`);
    openPanel();
  }
  function samplePixel(x: number, y: number) {
    if (!preview || !ready) return;
    const at = (y * preview.raw.width + x) * 4;
    const rgba = preview.raw.data.subarray(at, at + 4);
    sample(rgba[3] > 245 ? asHex(Array.from(rgba.subarray(0, 3))) : null);
  }

  async function doImport(files: File[], fps: number) {
    if (task.current) return false;
    const json = files.filter(f => /\.json$/i.test(f.name));
    const media = files.filter(f => !/\.json$/i.test(f.name));
    if (json.length > 1) { setError("每次只导入一份配方 JSON。"); return false; }
    const processor = media.length ? new Processor() : null;
    const active = { stop: () => processor?.close() };
    task.current = active;
    setError("");
    stopPlayback();
    setActivity({ kind: "import", label: "解码素材", done: 0, total: 0 });
    try {
      const file = json[0] ? parseRecipe(JSON.parse(await json[0].text())) : null;
      const next = processor ? await processor.request<"import">({ kind: "import", files: media, fps },
        (done, total) => { if (task.current === active) setActivity({ kind: "import", label: "解码素材", done, total }); }) : clip;
      if (!next) throw new Error("先导入原素材或加载对应示例，再应用配方。");
      if (task.current !== active) return false;
      const imported = file ? importRecipe(next, file) : null;
      selectClip(next, imported?.frame, imported?.recipe);
      if (processor) history.replaceState(null, "", location.pathname + location.search);
      setNotice(imported
        ? imported.skipped ? `已应用整段配方，跳过 ${imported.skipped} 个不匹配的单帧覆盖。` : "配方已应用。"
        : `已导入 ${next.frames.length} 帧。${next.hadZeroDuration ? " WebP 中的零时长帧按 1 ms 处理。" : ""}`);
      setImportOpen(false);
      return true;
    } catch (reason) {
      if (task.current === active) setError(errorText(reason));
      return false;
    } finally {
      processor?.close();
      if (task.current === active) { task.current = null; setActivity(null); }
    }
  }

  async function doExport(format: ExportKind, scale?: Scale) {
    if (!clip || !recipe || task.current) return;
    const processor = new Processor();
    const active = { stop: () => processor.close() };
    task.current = active;
    setError("");
    stopPlayback();
    setActivity({ kind: "export", label: "处理透明素材", done: 0, total: format === "png" ? 1 : clip.frames.length });
    try {
      const blob = await processor.request<"export">({ kind: "export", format, clip, recipe, frame: index, loop, scale },
        (done, total) => { if (task.current === active) setActivity({ kind: "export", label: "处理透明素材", done, total }); });
      if (task.current !== active) return;
      const suffix = format === "png" ? `-f${String(index + 1).padStart(3, "0")}` : "";
      const name = filename(clip) + suffix + (scale ? `-${scale.width}x${scale.height}` : "") + "." + format;
      download(blob, name);
      setNotice(`已导出 ${name}。`);
      setExportOpen(false);
    } catch (reason) {
      if (task.current === active) setError(errorText(reason));
    } finally {
      processor.close();
      if (task.current === active) { task.current = null; setActivity(null); }
    }
  }

  function saveRecipe() {
    if (!clip || !recipe) return;
    const json = JSON.stringify(exportRecipe(clip, recipe, index), null, 2) + "\n";
    download(new Blob([json], { type: "application/json" }), filename(clip) + ".recipe.json");
    setNotice("已导出配方 JSON，包含整段参数和单帧覆盖。");
  }
  function showImport(open: boolean) { setError(""); setImportOpen(open); }
  function showExport(open: boolean) { setError(""); setExportOpen(open); }
  const settingProps: SettingsPanelProps = {
    settings, disabled: !clip && !draft, hasClip: !!clip, pinned: !!recipe?.overrides[index], picking, canSample,
    pendingTitle: draft?.preset.title,
    advancedGroup, onAdvancedChange: setAdvancedGroup, alphaTrigger,
    custom, onChange: addSettings, onPreset: usePreset,
    onSavePreset: name => {
      setCustom(values => [...values.filter(v => v.title !== name),
        { id: "custom-" + Date.now(), title: name, settings: { ...settings }, detail: "我的处理预设" }]);
      setNotice(`已保存预设 · ${name}`);
    },
    onPin: pin, onReset: reset, onPick: togglePicking,
    onEstimate: () => { if (preview && ready) sample(estimateBorder(preview.raw)); },
  };
  const showProgress = activity &&
    (!importOpen || activity.kind !== "import") && (!exportOpen || activity.kind !== "export");

  return <div className="min-h-dvh">
    <header className="border-b">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div>
          <h1 className="text-lg leading-tight font-semibold">序列帧抠图工坊</h1>
          <p className="mt-1 text-xs text-muted-foreground">逐帧调参、对照预览，批量导出透明素材。</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary" className="hidden sm:inline-flex">仅本机处理</Badge>
          <Button size="sm" variant="outline" onClick={() => showImport(true)} disabled={!!activity}>
            <Upload />导入
          </Button>
          <Button size="sm" variant="outline" onClick={saveRecipe} disabled={!clip}><FileJson />导出配方</Button>
          <Button size="sm" onClick={() => showExport(true)} disabled={!clip || !!activity}><Download />导出</Button>
          <Button size="icon-sm" variant="ghost" aria-label={dark ? "切换浅色" : "切换深色"} onClick={() => setDark(v => !v)}>
            {dark ? <Sun /> : <Moon />}
          </Button>
        </div>
      </div>
    </header>
    <main className="mx-auto max-w-[1600px]">
      {showProgress && <div className="px-4 pt-3"><WorkProgress activity={activity} cancel={cancel} /></div>}
      {notice && <p className="px-4 pt-3 text-xs text-muted-foreground" role="status">{notice}</p>}
      {error && !importOpen && !exportOpen && <div className="px-4 pt-3">
        <p className="rounded-md border border-destructive/30 p-2 text-sm text-destructive" role="alert">{error}</p>
      </div>}
      <div role="group" aria-label="抠图工具" className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
        {desktop ? (
          <Button ref={panelToggle} size="sm" variant={panelOpen ? "secondary" : "outline"}
            aria-expanded={panelOpen} aria-controls={panelOpen ? settingsPanelId : undefined}
            onClick={() => panelOpen ? closePanel() : openPanel()}>
            <SlidersHorizontal />键控参数
          </Button>
        ) : <Sheet open={panelOpen} onOpenChange={open => open ? openPanel() : closePanel()}>
          <SheetTrigger asChild>
            <Button size="sm" variant="outline"><SlidersHorizontal />键控参数</Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-[min(90vw,22rem)]" onOpenAutoFocus={event => {
            if (advancedGroup === "alpha" && revealAlphaControls()) event.preventDefault();
          }}>
            <SheetHeader><SheetTitle>键控参数</SheetTitle><SheetDescription>整段参数和当前帧的独立设置。</SheetDescription></SheetHeader>
            <div ref={panelScroll} className="min-h-0 flex-1 overflow-auto"><SettingsPanel {...settingProps} /></div>
          </SheetContent>
        </Sheet>}
        {!panelOpen && <>
          <PresetPicker custom={custom} onPreset={usePreset} pendingTitle={draft?.preset.title} compact />
          <PickColorButton picking={picking} canSample={canSample} onPick={togglePicking} />
        </>}
      </div>
      <div className={panelOpen
        ? "grid grid-cols-1 lg:grid-cols-[278px_200px_minmax(0,1fr)] xl:grid-cols-[288px_224px_minmax(0,1fr)]"
        : "grid grid-cols-1 lg:grid-cols-[200px_minmax(0,1fr)] xl:grid-cols-[224px_minmax(0,1fr)]"}>
        {desktop && panelOpen && <aside id={settingsPanelId} aria-label="键控参数" className="border-r">
          <div ref={panelScroll} className="max-h-[calc(100dvh-9rem)] overflow-y-auto"><SettingsPanel {...settingProps} /></div>
        </aside>}
        <div className="order-3 border-t lg:order-none lg:border-t-0 lg:border-r">
          <Library clip={clip} clips={clips} demos={demos} demoError={demoError} frame={index} playing={playing}
            recipe={recipe} busy={!!activity} onSeek={seek} onClip={id => {
              const next = clips.find(c => c.id === id);
              if (next) selectClip(next);
            }} onDemo={demo => void loadExample(demo)} />
        </div>
        <Viewer clip={clip} preview={preview} previewFrame={rendered?.index} frame={index} totalMs={totalMs}
          time={timeline[index] ?? 0} playing={playing} loop={loop} picking={picking} busy={!!clip && !ready} buffer={buffer}
          view={view} onView={changeView} onSeek={seek} onPlay={togglePlay} onLoop={changeLoop}
          onPixel={samplePixel} onOpen={() => showImport(true)}
          onAdjustAlpha={() => openPanel("alpha")} />
      </div>
    </main>
    <ImportDialog open={importOpen} onOpen={showImport} activity={activity} error={error} onCancel={cancel} onImport={doImport} />
    {clip && <ExportDialog key={clip.id} open={exportOpen} onOpen={showExport} clip={clip} frame={index} activity={activity}
      error={error} onCancel={cancel} onExport={(kind, scale) => void doExport(kind, scale)} />}
  </div>;
}
