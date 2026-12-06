import { afterEach, expect, test, vi } from "vitest";
import type { Clip } from "../../src/engine/types";
import type { FramePreview, PreviewRequest } from "../../src/engine/worker-protocol";
import { BufferedPlayback } from "../../src/lib/buffered-playback";

type Pending = {
  job: PreviewRequest;
  resolve(preview: FramePreview): void;
  reject(error: Error): void;
};
const pending = vi.hoisted(() => [] as Pending[]);

vi.mock("@/lib/worker-client", () => ({
  Processor: class {
    request(job: PreviewRequest) {
      return new Promise<FramePreview>((resolve, reject) => pending.push({ job, resolve, reject }));
    }
    close() {}
  },
}));

afterEach(() => {
  pending.length = 0;
  vi.unstubAllGlobals();
});

test("turning off loop ignores a failed prefetch outside the remaining frames", async () => {
  const raf: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => raf.push(callback));
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal("navigator", { hardwareConcurrency: 4 });
  const clip: Clip = {
    id: "three", name: "three", width: 1, height: 1, screen: null, loop: true,
    frames: ["0", "1", "2"].map(hash => ({ name: hash, hash, durationMs: 42, blob: new Blob() })),
  };
  const paint = vi.fn();
  const ended = vi.fn();
  const player = new BufferedPlayback({
    clip, first: 1, loop: true, original: true, settings: () => null,
    present: paint, ended, buffering: () => {},
  });
  try {
    player.start();
    expect(pending.map(row => row.job.frame.hash)).toEqual(["1", "2", "0"]);
    player.setLoop(false);
    const preview: FramePreview = { raw: { width: 1, height: 1, data: new Uint8ClampedArray(4) } };
    pending[2].reject(new Error("obsolete prefetched frame failed"));
    pending[0].resolve(preview);
    pending[1].resolve(preview);
    await Promise.resolve();
    for (const now of [0, 42, 84]) raf.shift()?.(now);
    expect(paint.mock.calls.map(([index]) => index)).toEqual([1, 2]);
    expect(ended).toHaveBeenCalledExactlyOnceWith(undefined);
  } finally {
    player.close();
  }
});
