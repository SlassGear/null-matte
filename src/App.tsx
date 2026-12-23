import { Check, CircleHelp, Download, Ellipsis, FileJson, FileUp, Moon, Palette, Send, SlidersHorizontal, Sun, Upload, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { AboutDialog } from "@/components/about-dialog";
import { DockClampIcon } from "@/components/brand";
import { UnitLockup } from "@/slassgear-vi";
import { Library } from "@/components/library";
import { autoFor, FirstRunWizard, ModeGuide, scenarios, type Scenario } from "@/components/mode-guide";
import { ExportDialog, ImportDialog, WorkProgress, type Activity } from "@/components/media-dialogs";
import { EffectPicker, EstimateButton, KeyStatus, MethodPicker, MyPresets, PickColorButton, ScreenColor, SettingsPanel, type AdvancedGroup, type KeyChoice, type SettingsPanelProps } from "@/components/settings-panel";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Viewer, type PreviewView } from "@/components/viewer";
import { asHex, defaults, estimateBorder } from "@/engine/key.js";
import { pickedFrom, planImport, type ImportPlan, type Picked } from "@/engine/import-plan";
import { canonicalPreset, exportRecipe, importRecipe, initialRecipe, isAuto, methodOf, methodPreset, normalize, presets, readStoredPresets, readStoredRecipes, resolveAuto, sameSettings, presetState, settingsForPreset, untouched, type Method, type Preset } from "@/engine/recipes";
import { offsets } from "@/engine/timeline";
import type { Clip, Recipe, Scale, Settings } from "@/engine/types";
import type { ExportKind, FramePreview, PreviewRequest } from "@/engine/worker-protocol";
import { BufferedPlayback, type PlaybackBuffer } from "@/lib/buffered-playback";
import { getDemos, loadDemo, type Demo } from "@/lib/demos";
import { hasFiles, picksFromDrop } from "@/lib/drop-files";
import { connectHost, hostRequested, TOOL, type LoadMessage } from "@/lib/host";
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

type ThemeMode = "light" | "dark" | "slassgear";

function readTheme(): ThemeMode {
  const saved = readStored<unknown>("theme", null);
  if (saved === "light" || saved === "dark" || saved === "slassgear") return saved;
  return readStored("dark", false) ? "dark" : "light";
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
    recipes: readStoredRecipes(readStored("recipes", {})),
    draft: null,
  }));
  const [custom, setCustom] = useState(() => readStoredPresets(readStored("presets", [])));
  // Asked once on first use. Studio sessions and shared demo links open straight to work.
  const [scenario, setScenario] = useState(() => {
    const saved = readStored<{ scenario?: unknown } | null>("guide", null)?.scenario;
    return scenarios.find(s => s.id === saved)?.id;
  });
  const [wizard, setWizard] = useState(() => !scenario && !hostRequested() && !/(^|[#&])(demo|preset)=/.test(location.hash));
  const [guideOpen, setGuideOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const autoId = autoFor(scenario);
  const [theme, setTheme] = useState<ThemeMode>(readTheme);
  const [dockFlash, setDockFlash] = useState(false);
  const dockFlashTimer = useRef<number | null>(null);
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
  const [advancedGroup, setAdvancedGroup] = useState<AdvancedGroup>(() => readStored<AdvancedGroup>("advanced", ""));
  const [incoming, setIncoming] = useState<{ id: number; picks: Picked[] } | null>(null);
  // Opened by a desktop host (H3 Character Studio) with one clip to key and send back.
  const [host] = useState(connectHost);
  const [hostJob, setHostJob] = useState<{ id: string; label: string; clip: string } | null>(null);
  const hostLoad = useRef<(message: LoadMessage) => void>(() => {});
  const [dragging, setDragging] = useState(false);
  const recipeInput = useRef<HTMLInputElement>(null);
  const desktop = useSyncExternalStore(subscribeDesktop, isDesktop);
  const panelToggle = useRef<HTMLButtonElement>(null);
  const panelScroll = useRef<HTMLDivElement>(null);
  const alphaTrigger = useRef<HTMLButtonElement>(null);
  const [rendered, setRendered] = useState<Rendered>();
  const task = useRef<Task | null>(null);
  const previewer = useRef<LatestPreview | null>(null);
  const playback = useRef<BufferedPlayback | null>(null);
  const firstLink = useRef(false);
  const recipe = useMemo(() => clip ? recipes[clip.id] ?? initialRecipe(clip, autoId) : null, [autoId, clip, recipes]);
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
    const root = document.documentElement;
    root.classList.toggle("dark", theme !== "light");
    if (theme === "slassgear") root.dataset.theme = "slassgear";
    else delete root.dataset.theme;
    store("theme", theme);
    store("dark", theme !== "light");
  }, [theme]);
  useEffect(() => () => {
    if (dockFlashTimer.current) window.clearTimeout(dockFlashTimer.current);
  }, []);
  useEffect(() => { store("recipes", recipes); }, [recipes]);
  useEffect(() => { store("presets", custom); }, [custom]);
  useEffect(() => { store("advanced", advancedGroup); }, [advancedGroup]);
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
    setRecipeState(prior => {
      if (!imported && !prior.draft) return prior;
      const current = prior.recipes[next.id] ?? initialRecipe(next, autoId);
      const applied = imported ?? (prior.draft ? {
        ...current,
        shared: normalize(prior.draft.changes, settingsForPreset(prior.draft.preset, next.screen)),
        preset: prior.draft.preset.id,
      } : current);
      return { draft: null, recipes: { ...prior.recipes, [next.id]: applied } };
    });
  }, [autoId, stopPlayback]);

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
      // A stored recipe that is just an untuned preset follows the catalog's current suggestion.
      setRecipeState(prior => {
        if (!untouched(prior.recipes[next.id], next.screen)) return prior;
        const recipes = { ...prior.recipes };
        delete recipes[next.id];
        return { ...prior, recipes };
      });
      selectClip(next, frame);
      const suggested = presets.find(p => p.id === canonicalPreset(demo.suggested));
      setNotice(`已载入示例 · ${demo.title}${suggested ? ` · 「${suggested.title}」` : ""}`);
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
        // Commit each frame inside its animation frame; otherwise a busy main thread can run two
        // ticks before React renders and the earlier frame is never painted.
        present: (i, result) => flushSync(() => {
          setIndex(i);
          setRendered({ clip: clip.id, index: i, settings: settingsAt(i), preview: result });
        }),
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
      recipes: { ...prior.recipes, [clip.id]: update(prior.recipes[clip.id] ?? initialRecipe(clip, autoId)) },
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
      setNotice("已清除待用的抠图方式。");
      return;
    }
    if (recipe?.overrides[index]) pin();
    else {
      const initial = initialRecipe(clip, autoId);
      mutateRecipe(prior => ({ ...prior, shared: initial.shared, preset: initial.preset }));
    }
  }
  function applyPreset(preset: Preset) {
    setPicking(false);
    if (clip) {
      const values = settingsForPreset(preset, clip.screen);
      mutateRecipe(prior => prior.overrides[index]
        ? { ...prior, overrides: { ...prior.overrides, [index]: values } }
        : { ...prior, shared: values, preset: preset.id });
      const chosen = isAuto(preset.id) ? `（${resolveAuto(clip.screen, preset.id).label}）` : "";
      setNotice(`已使用 · ${preset.title}${chosen}${recipe?.overrides[index] ? "（仅当前帧）" : ""}`);
    } else {
      setRecipeState(prior => ({ ...prior, draft: { preset, changes: {} } }));
      setNotice(`已预选 · ${preset.title}，载入素材后应用。`);
    }
  }
  /**
   * A method starts from its first effect. Picking the active method again keeps the tuning;
   * the effect buttons (and 还原) are where tuning is undone. Values that only look like the
   * method (my presets, recipes without a preset) are replaced by its defaults.
   */
  function applyMethod(method: Method) {
    if (choice?.method === method && presets.some(p => p.id === choice.preset)) return;
    applyPreset(methodPreset(method, clip ? clip.screen : undefined, autoId));
  }
  function chooseScenario(next: Scenario) {
    const nextAuto = autoFor(next);
    if (nextAuto !== autoId) {
      stopPlayback();
      // A 自动 card already chosen and left untuned follows the new flavour.
      const card = presets.find(p => p.id === nextAuto)!;
      setRecipeState(prior => {
        const recipes = { ...prior.recipes };
        for (const c of clips) {
          const r = recipes[c.id], from = presets.find(p => p.id === r?.preset);
          // Demos keep their catalog suggestion; the illustration ones exist to show 保真.
          if (!r || !from || c.suggested || (from.id !== "auto" && from.id !== "auto-hard") || Object.keys(r.overrides).length ||
              !sameSettings(r.shared, settingsForPreset(from, c.screen))) continue;
          recipes[c.id] = { ...r, shared: settingsForPreset(card, c.screen), preset: nextAuto };
        }
        const draft = prior.draft && (prior.draft.preset.id === "auto" || prior.draft.preset.id === "auto-hard")
          ? { ...prior.draft, preset: card } : prior.draft;
        return { recipes, draft };
      });
    }
    setScenario(next);
    store("guide", { scenario: next });
    setWizard(false);
    const picked = scenarios.find(s => s.id === next)!;
    setNotice(`使用场景：${picked.title}。${picked.recommend}`);
  }
  function sample(color: string | null) {
    setPicking(false);
    if (!color) { setNotice("没有采到不透明像素，请换个位置取色。"); return; }
    addSettings({ color, enabled: true });
    setNotice(`背景色已设为 ${color.toUpperCase()}。`);
  }
  function samplePixel(x: number, y: number) {
    if (!preview || !ready) return;
    const at = (y * preview.raw.width + x) * 4;
    const rgba = preview.raw.data.subarray(at, at + 4);
    sample(rgba[3] > 245 ? asHex(Array.from(rgba.subarray(0, 3))) : null);
  }

  async function doImport(plan: ImportPlan, fps: number) {
    return !!await importPlan(plan, fps);
  }
  async function importPlan(plan: ImportPlan, fps: number): Promise<Clip | null> {
    if (task.current) return null;
    const processor = plan.media.length ? new Processor() : null;
    const active = { stop: () => processor?.close() };
    task.current = active;
    setError("");
    stopPlayback();
    setActivity({ kind: "import", label: "解码素材", done: 0, total: 0 });
    try {
      const next = processor ? await processor.request<"import">({ kind: "import", files: plan.media, fps, options: plan.options },
        (done, total, stage) => { if (task.current === active) setActivity({ kind: "import", label: "解码素材", stage, done, total }); }) : clip;
      if (!next) throw new Error("配方需要配合素材使用：请先载入素材，再导入配方。");
      if (task.current !== active) return null;
      const imported = plan.recipe ? importRecipe(next, plan.recipe.data) : null;
      selectClip(next, imported?.frame, imported?.recipe);
      if (processor) history.replaceState(null, "", location.pathname + location.search);
      const parts: string[] = [];
      if (processor) {
        const total = next.frames.reduce((sum, f) => sum + f.durationMs, 0);
        parts.push(`已导入 ${next.frames.length} 帧`);
        if (next.frames.length > 1) {
          parts.push(`约 ${Math.round(next.frames.length * 1000 / total)} fps${next.loop ? "" : "，不循环"}` +
            (plan.manifest ? `（按 ${plan.manifest.name}）` : ""));
        }
      }
      if (imported) {
        parts.push(imported.skipped ? `已应用配方，跳过 ${imported.skipped} 个不匹配的单帧设置` : "已应用配方");
      }
      if (plan.ignored.length) parts.push(`忽略 ${plan.ignored.length} 个文件`);
      if (next.hadZeroDuration) parts.push("WebP 中的零时长帧按 1 ms 处理");
      if (next.shortDelays) parts.push(`GIF 中 ${next.shortDelays} 帧时长过短，按 100 ms 播放（与浏览器一致）`);
      setNotice(parts.join(" · ") + "。");
      setImportOpen(false);
      return next;
    } catch (reason) {
      if (task.current === active) setError(errorText(reason));
      return null;
    } finally {
      processor?.close();
      if (task.current === active) { task.current = null; setActivity(null); }
    }
  }
  async function importRecipeFile(files: FileList | null) {
    const plan = await planImport(pickedFrom(files ?? []), !!clip);
    if (plan.blocking) setError(plan.blocking);
    else if (!plan.recipe || plan.media.length) setError("这个文件不是本工具导出的配方 JSON（muxian.recipe/1）。");
    else await doImport(plan, 24);
  }

  async function render(format: ExportKind, scale: Scale | undefined, done: (blob: Blob, clip: Clip, recipe: Recipe) => void | Promise<void>) {
    if (!clip || !recipe || task.current) return;
    const processor = new Processor();
    const active = { stop: () => processor.close() };
    task.current = active;
    setError("");
    stopPlayback();
    setActivity({ kind: "export", label: "处理透明素材", done: 0, total: format === "png" ? 1 : clip.frames.length });
    try {
      const blob = await processor.request<"export">({ kind: "export", format, clip, recipe, frame: index, loop, scale },
        (done, total, stage) => { if (task.current === active) setActivity({ kind: "export", label: "处理透明素材", stage, done, total }); });
      if (task.current !== active) return;
      await done(blob, clip, recipe);
    } catch (reason) {
      if (task.current === active) setError(errorText(reason));
    } finally {
      processor.close();
      if (task.current === active) { task.current = null; setActivity(null); }
    }
  }
  async function doExport(format: ExportKind, scale?: Scale) {
    await render(format, scale, (blob, clip) => {
      const suffix = format === "png" ? `-f${String(index + 1).padStart(3, "0")}` : "";
      const name = filename(clip) + suffix + (scale ? `-${scale.width}x${scale.height}` : "") + "." + format;
      download(blob, name);
      setNotice(`已导出 ${name}。`);
      setExportOpen(false);
    });
  }

  hostLoad.current = message => {
    void (async () => {
      if (task.current) { setNotice("正在处理，完成后请在 Studio 中重新打开抠图工坊。"); return; }
      const file = new File([message.zip], (message.label || "studio-clip") + ".zip", { type: "application/zip" });
      const plan = await planImport(pickedFrom([file]), !!clip);
      if (plan.blocking) { setError(plan.blocking); return; }
      const next = await importPlan(plan, 24);
      if (next) {
        setHostJob({ id: message.job_id, label: message.label, clip: next.id });
        setNotice(`已从 Studio 载入「${message.label || next.name}」。抠好后点「回传 Studio」。`);
      }
    })();
  };
  useEffect(() => {
    if (!host) return;
    const stop = host.listen(message => hostLoad.current(message));
    host.send({ type: "hello", tool: TOOL });
    return stop;
  }, [host]);
  const hostClip = !!hostJob && clip?.id === hostJob.clip;
  async function sendToHost() {
    if (!host || !hostJob || !hostClip) return;
    const job = hostJob.id;
    // Always the original size: Studio adds the result as a new version of the same raw clip.
    await render("zip", undefined, async (blob, clip, recipe) => {
      host.send({ type: "result", job_id: job, zip: await blob.arrayBuffer(), recipe: exportRecipe(clip, recipe, index), tool: TOOL });
      if (dockFlashTimer.current) window.clearTimeout(dockFlashTimer.current);
      setDockFlash(true);
      dockFlashTimer.current = window.setTimeout(() => setDockFlash(false), 950);
      setNotice("已回传 Studio。");
    });
  }
  function cancelHost() {
    if (!host || !hostJob) return;
    host.send({ type: "cancel", job_id: hostJob.id });
    setHostJob(null);
    setNotice("已放弃，Studio 中的原片没有改变。");
  }

  function saveRecipe() {
    if (!clip || !recipe) return;
    const json = JSON.stringify(exportRecipe(clip, recipe, index), null, 2) + "\n";
    download(new Blob([json], { type: "application/json" }), filename(clip) + ".recipe.json");
    setNotice("已导出配方 JSON，包含整段参数和单帧覆盖。");
  }
  function showImport(open: boolean) { setError(""); setImportOpen(open); if (!open) setIncoming(null); }
  const clearError = useCallback(() => setError(""), []);
  function showExport(open: boolean) { setError(""); setExportOpen(open); }
  // Files dropped anywhere open the import dialog instead of letting the browser navigate to them.
  const dragDepth = useRef(0);
  useEffect(() => {
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current++;
      setDragging(true);
    };
    const over = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (!dragDepth.current) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepth.current = 0;
      setDragging(false);
      if (e.defaultPrevented || !e.dataTransfer) return; // the dialog's own drop zone handled it
      e.preventDefault();
      if (task.current) { setNotice("正在处理，完成后再拖入。"); return; }
      void picksFromDrop(e.dataTransfer).then(picks => {
        setError("");
        setIncoming({ id: Date.now(), picks });
        setImportOpen(true);
      });
    };
    addEventListener("dragenter", enter);
    addEventListener("dragover", over);
    addEventListener("dragleave", leave);
    addEventListener("drop", drop);
    return () => {
      removeEventListener("dragenter", enter);
      removeEventListener("dragover", over);
      removeEventListener("dragleave", leave);
      removeEventListener("drop", drop);
    };
  }, []);

  const pinned = !!recipe?.overrides[index];
  // Before anything is loaded or chosen there is no preset to highlight.
  const presetInfo = clip || draft
    ? presetState(settings, clip ? clip.screen : undefined, clip ? recipe?.preset : draft?.preset.id, custom)
    : { id: undefined, adjusted: false, base: undefined };
  const choice: KeyChoice | undefined = presetInfo.id || clip || draft
    ? { method: methodOf(presetInfo.id, settings), preset: presetInfo.id, adjusted: presetInfo.adjusted }
    : undefined;
  const screen = clip ? clip.screen : undefined;
  const autoPick = clip && choice?.method === "auto" && isAuto(presetInfo.id) ? resolveAuto(clip.screen, presetInfo.id) : undefined;
  const estimate = () => { if (preview && ready) sample(estimateBorder(preview.raw)); };
  const settingProps: SettingsPanelProps = {
    settings, base: presetInfo.adjusted ? presetInfo.base : undefined,
    // 自动 picks its sliders from the screen colour, so they wait for a clip.
    disabled: !clip && (!draft || isAuto(draft.preset.id)), hasClip: !!clip, pinned,
    pendingTitle: draft?.preset.title, pendingAuto: !clip && isAuto(draft?.preset.id),
    advancedGroup, onAdvancedChange: setAdvancedGroup, alphaTrigger,
    onChange: addSettings,
    onPin: pin, onReset: reset,
  };
  const savePreset = (name: string) => {
    const id = "custom-" + Date.now();
    setCustom(values => [...values.filter(v => v.title !== name),
      { id, title: name, settings: { ...settings }, detail: "我保存的预设。" }]);
    // The values now equal the saved preset, so it is what the toolbar shows.
    if (clip) mutateRecipe(prior => prior.overrides[index] ? prior : { ...prior, preset: id });
    setNotice(`已保存预设 · ${name}`);
  };
  const showProgress = activity &&
    (!importOpen || activity.kind !== "import") && (!exportOpen || activity.kind !== "export");

  return <div className="min-h-dvh">
    <header className="border-b">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setAboutOpen(true)}
                aria-label="关于 SG-02 Null Matte"
                title="关于 SG-02 Null Matte"
                className="sg-host inline-flex items-center gap-2 rounded-md py-0.5 text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              >
                <UnitLockup still={playing || !!activity || (!!clip && !ready)} />
                <span className="rounded border border-border/80 bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] leading-none tracking-wider text-muted-foreground transition-colors hover:border-[#22d3ee]/50 hover:text-foreground">
                  [SG-02]
                </span>
              </button>
              <h1 className="sr-only">Null Matte — 序列帧抠图工坊</h1>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {hostJob ? `来自 H3 Character Studio · ${hostJob.label}` : "序列帧抠图工坊 · 逐帧调参、对照预览，批量导出透明素材。"}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {host && (
            <span
              data-slot="host-dock-badge"
              data-flash={dockFlash ? "true" : "false"}
              title="已与 SG-01 Rift Frame 宿主对接"
              className="sg-dock-badge inline-flex items-center gap-1.5 rounded-md border border-[#22d3ee]/55 bg-[#22d3ee]/12 px-2 py-1 font-mono text-[11px] font-medium tracking-wide text-[#0891b2] dark:text-[#22d3ee]"
            >
              <DockClampIcon scale={1} />
              <span>DOCKED · SG-01</span>
            </span>
          )}
          <Button size="sm" variant="outline" onClick={() => showImport(true)} disabled={!!activity}>
            <Upload />导入
          </Button>
          {hostJob && <>
            <Button size="sm" onClick={() => void sendToHost()} disabled={!hostClip || !!activity}
              title={hostClip ? undefined : "请选回 Studio 载入的素材"}><Send />回传 Studio</Button>
            <Button size="sm" variant="ghost" onClick={cancelHost} disabled={!!activity}><X />放弃</Button>
          </>}
          <Button size="sm" variant={hostJob ? "outline" : "default"} onClick={() => showExport(true)} disabled={!clip || !!activity}><Download />导出</Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon-sm" variant="ghost" aria-label="更多"><Ellipsis /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={!clip} onSelect={saveRecipe}><FileJson />导出配方</DropdownMenuItem>
              <DropdownMenuItem disabled={!!activity} onSelect={() => recipeInput.current?.click()}><FileUp />导入配方</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <input ref={recipeInput} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1}
            aria-label="选择配方 JSON" onChange={e => { void importRecipeFile(e.target.files); e.currentTarget.value = ""; }} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon-sm" variant="ghost" aria-label="切换主题" title="切换主题">
                {theme === "slassgear" ? <Palette className="text-[#22d3ee]" /> : theme === "dark" ? <Moon /> : <Sun />}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuLabel className="text-xs text-muted-foreground">外观主题</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setTheme("light")}>
                <Sun />
                <span className="flex-1">浅色（默认）</span>
                {theme === "light" && <Check className="size-3.5" />}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setTheme("dark")}>
                <Moon />
                <span className="flex-1">深色</span>
                {theme === "dark" && <Check className="size-3.5" />}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setTheme("slassgear")}>
                <span
                  aria-hidden="true"
                  className="inline-flex size-4 items-center justify-center rounded-sm border border-[#323946] bg-[#14171d]"
                >
                  <span className="size-1.5 rounded-[1px] bg-[#22d3ee]" />
                </span>
                <span className="flex-1">SlassGear 暗色</span>
                {theme === "slassgear" && <Check className="size-3.5 text-[#22d3ee]" />}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
    <main className="mx-auto max-w-[1600px]">
      {showProgress && <div className="fixed right-4 bottom-4 z-40"><WorkProgress activity={activity} cancel={cancel} floating /></div>}
      {notice && <p className="px-4 pt-3 text-xs text-muted-foreground" role="status">{notice}</p>}
      {error && !importOpen && !exportOpen && <div className="px-4 pt-3">
        <p className="rounded-md border border-destructive/30 p-2 text-sm text-destructive" role="alert">{error}</p>
      </div>}
      <div role="group" aria-label="抠图工具" className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2">
        <MethodPicker choice={choice} compact={!desktop} onMethod={applyMethod} />
        <EffectPicker choice={choice} screen={screen} compact={!desktop} onEffect={applyPreset} />
        <div className="flex flex-wrap items-center gap-2">
          <ScreenColor settings={settings} disabled={!clip && !draft} onChange={addSettings} />
          <PickColorButton picking={picking} canSample={canSample} onPick={togglePicking} />
          <EstimateButton canSample={canSample} onEstimate={estimate} />
        </div>
        <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
          <MyPresets custom={custom} active={presetInfo.id} disabled={!clip && !draft} onPreset={applyPreset} onSave={savePreset} />
          <Button size="sm" variant="ghost" className="shrink-0" onClick={() => setGuideOpen(true)}>
            <CircleHelp />怎么选
          </Button>
          {desktop ? (
            <Button ref={panelToggle} size="sm" variant={panelOpen ? "secondary" : "outline"}
              aria-expanded={panelOpen} aria-controls={panelOpen ? settingsPanelId : undefined}
              onClick={() => panelOpen ? closePanel() : openPanel()}>
              <SlidersHorizontal />微调
            </Button>
          ) : <Sheet open={panelOpen} onOpenChange={open => open ? openPanel() : closePanel()}>
            <SheetTrigger asChild>
              <Button size="sm" variant="outline"><SlidersHorizontal />微调</Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-[min(90vw,22rem)]" onOpenAutoFocus={event => {
              if (advancedGroup === "alpha" && revealAlphaControls()) event.preventDefault();
            }}>
              <SheetHeader className="sr-only"><SheetTitle>微调</SheetTitle><SheetDescription>整段参数和当前帧的独立设置。</SheetDescription></SheetHeader>
              <div ref={panelScroll} className="min-h-0 flex-1 overflow-auto"><SettingsPanel {...settingProps} /></div>
            </SheetContent>
          </Sheet>}
        </div>
      </div>
      <p aria-label="当前抠图方式" className="border-b bg-muted/60 px-4 py-1.5 text-xs text-muted-foreground">
        <KeyStatus choice={choice} screen={screen} custom={custom} auto={autoPick} />
      </p>
      <div className={panelOpen
        ? "grid grid-cols-1 lg:grid-cols-[278px_200px_minmax(0,1fr)] xl:grid-cols-[288px_224px_minmax(0,1fr)]"
        : "grid grid-cols-1 lg:grid-cols-[200px_minmax(0,1fr)] xl:grid-cols-[224px_minmax(0,1fr)]"}>
        {desktop && panelOpen && <aside id={settingsPanelId} aria-label="微调" className="border-r">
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
          demos={demos} demoBusy={!!activity} onDemo={demo => void loadExample(demo)}
          onAdjustAlpha={() => openPanel("alpha")} />
      </div>
    </main>
    <ImportDialog open={importOpen} onOpen={showImport} activity={activity} error={error} hasClip={!!clip}
      incoming={incoming} onClearError={clearError} onCancel={cancel} onImport={doImport} />
    {dragging && !importOpen && !activity && <div aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-background/70 backdrop-blur-sm">
      <div className="rounded-lg border-2 border-dashed border-primary bg-background px-6 py-4 text-sm font-medium">
        松开以导入图片、序列文件夹或 ZIP
      </div>
    </div>}
    <FirstRunWizard open={wizard} onChoose={chooseScenario} />
    <ModeGuide open={guideOpen} onOpenChange={setGuideOpen} scenario={scenario} onScenario={chooseScenario} />
    <AboutDialog open={aboutOpen} onOpenChange={setAboutOpen} />
    {clip && <ExportDialog key={clip.id} open={exportOpen} onOpen={showExport} clip={clip} frame={index} activity={activity}
      error={error} onCancel={cancel} onExport={(kind, scale) => void doExport(kind, scale)} />}
  </div>;
}
