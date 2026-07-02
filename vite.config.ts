import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const apiPort = process.env.API_PORT ?? "5174";
const webPort = Number(process.env.PORT ?? process.env.WEB_PORT ?? 5173);

export default defineConfig({
  plugins: [react()],
  build: {
    // Mermaid is loaded lazily for diagram rendering, but its parser emits one
    // intentional async chunk slightly above Vite's 500 kB default warning.
    chunkSizeWarningLimit: 650,
  },
  server: {
    port: webPort,
    proxy: {
      "/api": {
        target: `http://localhost:${apiPort}`,
        changeOrigin: true,
      },
    },
  },
});
