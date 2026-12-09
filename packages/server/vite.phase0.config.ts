import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig({
  root: "phase0",
  plugins: [viteSingleFile()],
  build: { outDir: "../dist/phase0", emptyOutDir: true, target: "es2022" },
});
