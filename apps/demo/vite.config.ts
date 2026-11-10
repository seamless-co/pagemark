import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  build: { rollupOptions: { input: ["index.html", "local.html", "frame.html"] } },
  server: {
    port: 5183,
    proxy: { "/api": "http://localhost:8787" },
  },
  preview: {
    port: 5184,
    proxy: { "/api": "http://localhost:8787" },
  },
});
