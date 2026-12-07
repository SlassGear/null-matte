/**
 * Host mode: an app such as H3 Character Studio opens the workshop with `#host=h3studio`,
 * sends one PNG sequence ZIP to key, and receives the transparent ZIP back.
 *
 * Protocol `h3studio.matting/1`, every message carries `protocol`:
 *   tool → host  { type: "hello", tool }
 *   host → tool  { type: "load", job_id, label, zip: ArrayBuffer }
 *   tool → host  { type: "result", job_id, zip: ArrayBuffer, recipe, tool }
 *   tool → host  { type: "cancel", job_id }
 * Both ZIPs use the same layout as the file export: frames/*.png and animation.json.
 */
import { version } from "../../package.json";

export const PROTOCOL = "h3studio.matting/1";
export const TOOL = { name: "chroma-key-workbench-web", version };
const MAX_ZIP = 512 * 1024 * 1024;

export interface LoadMessage { type: "load"; job_id: string; label: string; zip: ArrayBuffer }
export type ToolMessage =
  | { type: "hello"; tool: typeof TOOL }
  | { type: "result"; job_id: string; zip: ArrayBuffer; recipe: unknown; tool: typeof TOOL }
  | { type: "cancel"; job_id: string };

export interface HostChannel {
  send(message: ToolMessage): void;
  listen(onLoad: (message: LoadMessage) => void): () => void;
}

/** Bridge injected by a desktop host's preload script (Electron contextBridge). */
interface Bridge {
  send(message: unknown): void;
  onMessage(callback: (message: unknown) => void): () => void;
}
declare global {
  interface Window { h3studioHost?: Bridge }
}

export function parseLoad(data: unknown): LoadMessage | null {
  if (!data || typeof data !== "object") return null;
  const m = data as Record<string, unknown>;
  if (m.protocol !== PROTOCOL || m.type !== "load") return null;
  if (typeof m.job_id !== "string" || !m.job_id || m.job_id.length > 128) return null;
  if (!(m.zip instanceof ArrayBuffer) || !m.zip.byteLength || m.zip.byteLength > MAX_ZIP) return null;
  const label = typeof m.label === "string" ? m.label.slice(0, 120) : "";
  return { type: "load", job_id: m.job_id, label, zip: m.zip };
}

export function hostRequested(hash = location.hash) {
  return new URLSearchParams(hash.slice(1)).get("host") === "h3studio";
}

export function connectHost(hash = location.hash): HostChannel | null {
  if (!hostRequested(hash)) return null;
  const bridge = window.h3studioHost;
  if (bridge) return {
    send: message => bridge.send({ protocol: PROTOCOL, ...message }),
    listen: onLoad => bridge.onMessage(data => { const m = parseLoad(data); if (m) onLoad(m); }),
  };
  const target = window.opener as Window | null ?? (window.parent !== window ? window.parent : null);
  if (!target) return null;
  // Frames only go back to the origin that sent them.
  let origin: string | null = null;
  return {
    send: message => {
      if (message.type === "hello") target.postMessage({ protocol: PROTOCOL, ...message }, "*");
      else if (origin) target.postMessage({ protocol: PROTOCOL, ...message }, origin);
    },
    listen: onLoad => {
      const handle = (event: MessageEvent) => {
        if (event.source !== target) return;
        const m = parseLoad(event.data);
        if (!m) return;
        origin = event.origin;
        onLoad(m);
      };
      addEventListener("message", handle);
      return () => removeEventListener("message", handle);
    },
  };
}
