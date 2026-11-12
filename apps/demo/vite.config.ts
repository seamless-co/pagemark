import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * NOTE: `vite build --mode profile` makes the build `scripts/measure-renders.ts` measures: React's profiling build,
 * the only production build that times its drawing, left unminified so components keep their names.
 */
const PROFILING: Record<string, string> = { "react-dom/client": "react-dom/profiling" };

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  resolve: { alias: mode === "profile" ? PROFILING : {} },
  build: { minify: mode !== "profile", rollupOptions: { input: ["index.html", "local.html", "frame.html"] } },
  server: {
    port: 5183,
    proxy: { "/api": "http://localhost:8787" },
  },
  preview: {
    port: 5184,
    proxy: { "/api": "http://localhost:8787" },
  },
}));
