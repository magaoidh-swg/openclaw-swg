import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In development the game master service and the studio service run beside the web application;
// in the stack the entry proxy routes the same paths.
const core = process.env.GM_CORE_URL ?? "http://127.0.0.1:8080";
const studio = process.env.GM_STUDIO_URL ?? "http://127.0.0.1:8090";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
  server: {
    proxy: {
      "/api": core,
      "/studio": studio,
    },
  },
});
