import { builtinModules } from "node:module";
import { defineConfig } from "vite";

// Hauptprozess (bzw. mit ENTRY=preload die Brücke) als je eine eigenständige Datei mit allen
// Abhängigkeiten darin: Das fertige Programm braucht keinen node_modules-Ordner, und die Brücke darf
// im Sicherheitsmodus nichts anderes nachladen als "electron".
// Mit ENTRY=web entsteht die Web-Version (dist/web.cjs): derselbe Kern, ohne Electron.
const ENTRIES: Record<string, Record<string, string>> = {
  preload: { preload: "src/preload.ts" },
  web: { web: "src/web/server.ts" },
};
const entry = ENTRIES[process.env.ENTRY ?? ""] ?? { main: "src/main/main.ts" };

export default defineConfig({
  build: {
    ssr: true,
    outDir: "dist",
    emptyOutDir: false,
    target: "node22",
    minify: false,
    rollupOptions: {
      input: entry,
      external: ["electron", ...builtinModules, ...builtinModules.map((m) => `node:${m}`)],
      output: { format: "cjs", entryFileNames: "[name].cjs", inlineDynamicImports: true },
    },
  },
  ssr: { noExternal: true },
});
