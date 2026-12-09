// Baut die Brücke (preload) und die Web-Version als je eine eigenständige Datei. Ein eigenes Skript,
// weil Umgebungsvariablen in npm-Skripten unter Windows und macOS unterschiedlich gesetzt werden.
import { fileURLToPath } from "node:url";
import { build } from "vite";

for (const entry of ["preload", "web"]) {
  process.env.ENTRY = entry;
  await build({ configFile: fileURLToPath(new URL("../vite.main.config.ts", import.meta.url)), logLevel: "warn" });
}
