// Package the built workshop for H3 Character Studio: one ZIP plus studio-manifest.json.
// Studio downloads the manifest from the website, checks protocol and SHA-256, and caches the ZIP.
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { strToU8, zipSync } from "fflate";

const root = fileURLToPath(new URL("..", import.meta.url));
const dist = path.join(root, "dist");
const out = path.join(root, "output", "studio");
const { version } = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
// Fixed timestamps keep the ZIP byte-identical for the same build output.
const stamp = { mtime: new Date("2026-01-01T00:00:00Z") };

async function walk(dir, prefix = "") {
  const rows = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const rel = prefix + entry.name;
    if (entry.isDirectory()) rows.push(...await walk(path.join(dir, entry.name), rel + "/"));
    else if (entry.isFile()) rows.push(rel);
  }
  return rows;
}

const files = {};
for (const rel of (await walk(dist)).sort()) {
  // Demo clips stay on the website; in Studio the user's own frames are loaded.
  if (rel.startsWith("demos/")) continue;
  files[rel] = [new Uint8Array(await readFile(path.join(dist, rel))), stamp];
}
if (!files["index.html"]) throw new Error("dist/index.html is missing; run pnpm build first");
files["demos/catalog.json"] = [strToU8(JSON.stringify({ demos: [] })), stamp];

const zip = zipSync(files, { level: 9 });
const name = `matting-web-${version}.zip`;
const manifest = {
  schema: "h3studio.matting-tool", schema_version: 1,
  name: "chroma-key-workbench-web", title: "Null Matte — 序列帧抠图工坊", version,
  protocol: "h3studio.matting/1", entry: "index.html",
  zip: name, size: zip.byteLength, sha256: createHash("sha256").update(zip).digest("hex"),
};
await mkdir(out, { recursive: true });
await writeFile(path.join(out, name), zip);
await writeFile(path.join(out, "studio-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`${name} · ${(zip.byteLength / 1024).toFixed(0)} KiB · ${manifest.sha256}`);
