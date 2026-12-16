/**
 * Verpackt die Desktop-App als startbares Programm:
 *   release/Lernbegleiter-<system>-<architektur>/
 * Ohne Angaben für dieses Betriebssystem. Für ein anderes:
 *   node scripts/package.mjs --platform=win32 --arch=x64
 *   node scripts/package.mjs --platform=darwin --arch=arm64   (Mac mit Apple-Chip)
 *   node scripts/package.mjs --platform=darwin --arch=x64     (Mac mit Intel-Chip)
 * Vorher: npm run build. Die gebauten Dateien enthalten schon alle Abhängigkeiten.
 * Die Mac-Fassung ist danach noch unsigniert; scripts/sign-mac.sh signiert sie ad hoc.
 */
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { packager } from "@electron/packager";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const require = createRequire(import.meta.url);
const desktop = JSON.parse(await readFile(here("../package.json"), "utf8"));
const release = here("../../../release");
const stage = `${release}/stage`;

const { values } = parseArgs({ options: { platform: { type: "string" }, arch: { type: "string" } } });
const platform = values.platform ?? process.platform;
const arch = values.arch ?? process.arch;
if (!["win32", "darwin", "linux"].includes(platform)) throw new Error(`Unbekanntes System: ${platform}`);
if (!["x64", "arm64"].includes(arch)) throw new Error(`Unbekannte Architektur: ${arch}`);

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
  buildVersion: desktop.version,
  electronVersion: require("electron/package.json").version,
  platform,
  arch,
  asar: true,
  overwrite: true,
  prune: false,
  appCopyright: "Lernbegleiter",
  win32metadata: { CompanyName: "Lernbegleiter", FileDescription: "Lernbegleiter", ProductName: "Lernbegleiter" },
  // Mac: eigene Kennung, damit macOS Einstellungen und Schlüsselbund-Eintrag der App zuordnet.
  appBundleId: "app.lernbegleiter.desktop",
  appCategoryType: "public.app-category.education",
  darwinDarkModeSupport: true,
});
await rm(stage, { recursive: true, force: true });
console.log(`Fertig: ${out}`);
