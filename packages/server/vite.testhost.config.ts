import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig({
  root: "test-host",
  plugins: [viteSingleFile()],
  build: { outDir: "../dist/test-host", emptyOutDir: true, target: "es2022" },
});
