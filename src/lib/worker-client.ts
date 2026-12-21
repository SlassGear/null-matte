import type { Job, Results, WorkerResponse } from "@/engine/worker-protocol";

type Pending = {
  progress?: (done: number, total: number, stage?: string) => void;
  resolve(value: WorkerResponse & { event: "done" }): void;
  reject(error: Error): void;
};

export class Processor {
  private sequence = 0;
  private pending = new Map<number, Pending>();
  private worker = new Worker(new URL("../engine/processor.worker.ts", import.meta.url), { type: "module" });

  constructor() {
    this.worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
      const pending = this.pending.get(data.id);
      if (!pending) return;
      if (data.event === "progress") { pending.progress?.(data.done, data.total, data.stage); return; }
      this.pending.delete(data.id);
      if (data.event === "error") pending.reject(new Error(data.message));
      else pending.resolve(data);
    };
    this.worker.onerror = event => {
      for (const pending of this.pending.values()) pending.reject(new Error(event.message || "处理器启动失败。"));
      this.pending.clear();
    };
  }

  request<T extends Job["kind"]>(
    job: Extract<Job, { kind: T }>, progress?: Pending["progress"],
  ): Promise<Results[T]> {
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { progress, resolve: data => resolve(data.value as Results[T]), reject });
      this.worker.postMessage({ id, job });
    });
  }

  close() {
    this.worker.terminate();
    for (const pending of this.pending.values()) pending.reject(new DOMException("已取消", "AbortError"));
    this.pending.clear();
  }
}
