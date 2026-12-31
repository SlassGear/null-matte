import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";

// The website and the ZIP for Rift Frame carry the terms of the visual identity.
const visualIdentityTerms = {
  name: "visual-identity-terms",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "LICENSE-VI.md", source: readFileSync(new URL("./LICENSE-VI.md", import.meta.url)) });
  },
} satisfies Plugin;

export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss(), visualIdentityTerms],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  worker: { format: "es" },
  server: { host: "127.0.0.1", port: 18766, strictPort: true },
  preview: { host: "127.0.0.1", port: 18767, strictPort: true },
});
