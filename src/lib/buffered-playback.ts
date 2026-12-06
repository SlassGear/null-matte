import type { Clip, Settings } from "@/engine/types";
import type { FramePreview } from "@/engine/worker-protocol";
import { Processor } from "@/lib/worker-client";

const targetCachedBytes = 192 * 1024 * 1024;
const maxPreroll = 60;

export interface PlaybackBuffer {
  ready: number;
  total: number;
}

interface PlaybackOptions {
  clip: Clip;
  first: number;
  loop: boolean;
  original: boolean;
  settings(index: number): Settings | null;
  present(index: number, preview: FramePreview): void;
  buffering(status: PlaybackBuffer | null): void;
  ended(error?: unknown): void;
}

export class BufferedPlayback {
  private cursor: number;
  private loop: boolean;
  private capacity: number;
  private processors: Processor[] = [];
  private idle: Processor[] = [];
  private cache = new Map<number, FramePreview>();
  private pending = new Set<number>();
  private order: number[] = [];
  private wanted = new Set<number>();
  private deadline: number | undefined;
  private waiting = false;
  private status: PlaybackBuffer | null = null;
  private raf = 0;
  private closed = false;

  constructor(private options: PlaybackOptions) {
    this.cursor = options.first;
    this.loop = options.loop;
    const { width, height, frames } = options.clip;
    const frameBytes = width * height * (options.original ? 4 : 8);
    // This targets retained frame memory. Two very large slots may exceed it, but playback needs both.
    this.capacity = Math.min(frames.length, Math.max(2, Math.floor(targetCachedBytes / frameBytes)));
    const cores = Math.max(1, (navigator.hardwareConcurrency || 2) - 1);
    const concurrent = Math.min(3, cores, this.capacity, Math.max(1, Math.floor(targetCachedBytes / 4 / frameBytes)));
    try {
      for (let i = 0; i < concurrent; i++) this.processors.push(new Processor());
    } catch (error) {
      this.close();
      throw error;
    }
    this.idle = [...this.processors];
  }

  start(seed?: FramePreview) {
    if (seed) this.cache.set(this.cursor, seed);
    this.plan();
    this.raf = requestAnimationFrame(this.tick);
  }

  setLoop(loop: boolean) {
    this.loop = loop;
    this.plan();
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    cancelAnimationFrame(this.raf);
    for (const processor of this.processors) processor.close();
    this.cache.clear();
    this.pending.clear();
  }

  private plan() {
    const n = this.options.clip.frames.length;
    const count = this.loop ? this.capacity : Math.min(this.capacity, n - this.cursor);
    this.order = Array.from({ length: count }, (_, i) => (this.cursor + i) % n);
    this.wanted = new Set(this.order);
    for (const index of this.cache.keys()) if (!this.wanted.has(index)) this.cache.delete(index);
    this.fill();
  }

  private fill() {
    while (!this.closed && this.idle.length) {
      const next = this.order.find(index => !this.cache.has(index) && !this.pending.has(index));
      if (next === undefined) break;
      const processor = this.idle.pop()!;
      this.pending.add(next);
      void processor.request<"preview">({
        kind: "preview", frame: this.options.clip.frames[next], settings: this.options.settings(next), transient: true,
      }).then(preview => {
        if (this.closed) return;
        this.pending.delete(next);
        if (this.wanted.has(next)) this.cache.set(next, preview);
        this.idle.push(processor);
        this.fill();
      }, error => {
        if (this.closed) return;
        this.pending.delete(next);
        if (this.wanted.has(next)) { this.finish(error); return; }
        this.idle.push(processor);
        this.fill();
      });
    }
  }

  private report(next: PlaybackBuffer | null) {
    if (next?.ready === this.status?.ready && next?.total === this.status?.total) return;
    this.status = next;
    this.options.buffering(next);
  }

  private present(index: number, preview: FramePreview, at: number) {
    this.cursor = index;
    this.deadline = at + this.options.clip.frames[index].durationMs;
    this.waiting = false;
    this.options.present(index, preview);
    this.report(null);
    this.plan();
  }

  private finish(error?: unknown) {
    this.close();
    this.options.ended(error);
  }

  private tick = (now: number) => {
    if (this.closed) return;
    if (this.deadline === undefined) {
      const window = this.order.slice(0, maxPreroll);
      const ready = window.filter(index => this.cache.has(index)).length;
      const first = this.cache.get(this.cursor);
      if (first && ready === window.length) this.present(this.cursor, first, now);
      else this.report({ ready, total: window.length });
    } else if (now >= this.deadline) {
      const frames = this.options.clip.frames;
      const wrapped = this.cursor === frames.length - 1;
      if (wrapped && !this.loop) { this.finish(); return; }
      const next = wrapped ? 0 : this.cursor + 1;
      const preview = this.cache.get(next);
      if (preview) {
        // Keep the source cadence during ordinary rendering and restart time after a real stall.
        const late = this.waiting || now - this.deadline >= frames[next].durationMs;
        this.present(next, preview, late ? now : this.deadline);
      } else {
        this.waiting = true;
        this.report({ ready: 0, total: 1 });
      }
    }
    this.raf = requestAnimationFrame(this.tick);
  };
}
