/**
 * Verpackt die Desktop-App als startbares Programm für dieses Betriebssystem:
 *   app/release/Lernbegleiter-<system>-<architektur>/
 * Vorher: npm run build. Die gebauten Dateien enthalten schon alle Abhängigkeiten.
 */
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { packager } from "@electron/packager";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const require = createRequire(import.meta.url);
const desktop = JSON.parse(await readFile(here("../package.json"), "utf8"));
const release = here("../../../release");
const stage = `${release}/stage`;

await rm(stage, { recursive: true, force: true });
await mkdir(stage, { recursive: true });
await cp(here("../dist"), `${stage}/dist`, { recursive: true });
await writeFile(
  `${stage}/package.json`,
  JSON.stringify({ name: "lernbegleiter", productName: "Lernbegleiter", version: desktop.version, description: desktop.description, main: "dist/main.cjs" }, null, 2),
);

const [out] = await packager({
  dir: stage,
  out: release,
  name: "Lernbegleiter",
  executableName: "Lernbegleiter",
  appVersion: desktop.version,
  electronVersion: require("electron/package.json").version,
  platform: process.platform,
  arch: process.arch,
  asar: true,
  overwrite: true,
  prune: false,
  appCopyright: "Lernbegleiter",
  win32metadata: { CompanyName: "Lernbegleiter", FileDescription: "Lernbegleiter", ProductName: "Lernbegleiter" },
});
await rm(stage, { recursive: true, force: true });
console.log(`Fertig: ${out}`);
