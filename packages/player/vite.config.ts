import { defineConfig } from "vite";

// Die Testseite (Player ohne Claude). Landet in app/dist und läuft als statische Webseite.
export default defineConfig({
  root: "demo",
  base: "./",
  build: { outDir: "../../../dist", emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: 4000 },
});
