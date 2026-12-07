import { describe, expect, it } from "vitest";
import { hostRequested, parseLoad, PROTOCOL } from "../../src/lib/host";

describe("host protocol", () => {
  const zip = new Uint8Array([80, 75, 3, 4]).buffer;

  it("only enters host mode for #host=h3studio", () => {
    expect(hostRequested("#host=h3studio")).toBe(true);
    expect(hostRequested("#demo=a&host=h3studio")).toBe(true);
    expect(hostRequested("#host=other")).toBe(false);
    expect(hostRequested("")).toBe(false);
  });

  it("accepts a load with protocol, job id and ZIP bytes", () => {
    expect(parseLoad({ protocol: PROTOCOL, type: "load", job_id: "j1", label: "Walk", zip }))
      .toEqual({ type: "load", job_id: "j1", label: "Walk", zip });
  });

  it("rejects other protocols, shapes and empty payloads", () => {
    for (const bad of [
      null, "load", { type: "load", job_id: "j1", zip },
      { protocol: "h3studio.matting/2", type: "load", job_id: "j1", zip },
      { protocol: PROTOCOL, type: "result", job_id: "j1", zip },
      { protocol: PROTOCOL, type: "load", job_id: "", zip },
      { protocol: PROTOCOL, type: "load", job_id: "j1", zip: new ArrayBuffer(0) },
      { protocol: PROTOCOL, type: "load", job_id: "j1", zip: [1, 2] },
    ]) expect(parseLoad(bad)).toBeNull();
  });
});
