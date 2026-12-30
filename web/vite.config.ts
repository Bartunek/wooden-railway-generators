import { join } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const root = import.meta.dirname;
const api = `http://127.0.0.1:${process.env["PORT"] ?? 5184}`;

export default defineConfig({
  root,
  plugins: [react()],
  // The API refuses foreign origins, so the proxy presents itself as the API's own.
  server: { host: "127.0.0.1", port: 5183, strictPort: true, proxy: { "/api": { target: api, changeOrigin: true, headers: { origin: api } } }, fs: { allow: [join(root, "..")] } },
  worker: { format: "es" },
  build: { outDir: join(root, "../dist/web"), emptyOutDir: true, target: "es2023", chunkSizeWarningLimit: 1600 },
});
