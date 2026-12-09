import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// Der Player als EINE eigenständige HTML-Datei, ausgeliefert als ui://-Ressource.
export default defineConfig({
  root: "widget",
  plugins: [viteSingleFile()],
  build: { outDir: "../dist/widget", emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: 4000 },
});
