import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

/** Startet den vorhandenen Chrome oder Edge ohne Fenster. */
export async function launch() {
  const errors = [];
  for (const channel of ["chrome", "msedge"]) {
    try {
      return await chromium.launch({ channel, headless: true });
    } catch (e) {
      errors.push(`${channel}: ${String(e).split("\n")[0]}`);
    }
  }
  // Sonst das Chromium von Playwright, falls installiert.
  try {
    return await chromium.launch({ headless: true });
  } catch (e) {
    errors.push(`chromium: ${String(e).split("\n")[0]}`);
  }
  throw new Error(`Weder Chrome noch Edge gefunden.\n${errors.join("\n")}`);
}

/** Liefert die gebaute Testseite (app/dist) aus. ?stumm: Stimme läuft unhörbar. */
export async function serveDemo() {
  const root = fileURLToPath(new URL("../../../dist/", import.meta.url));
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
  const server = createServer(async (req, res) => {
    const path = normalize(new URL(req.url, "http://x").pathname).replace(/^[\\/]+/, "") || "index.html";
    try {
      const body = await readFile(join(root, path));
      res.writeHead(200, { "content-type": types[extname(path)] ?? "application/octet-stream" }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return {
    url: `http://127.0.0.1:${server.address().port}/?stumm`,
    close: () => {
      server.closeAllConnections();
      return new Promise((r) => server.close(r));
    },
  };
}

/** Der Frame, in dem das Widget wirklich läuft (Host -> Proxy -> Widget). */
export async function widgetFrame(page, selector, timeout = 15000, index = 0) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const found = [];
    for (const f of page.frames()) {
      if (f.parentFrame()?.parentFrame() === page.mainFrame() && (await f.$(selector).catch(() => null))) found.push(f);
    }
    if (found[index]) return found[index];
    await page.waitForTimeout(100);
  }
  throw new Error(`Widget mit ${selector} nicht gefunden`);
}

/** Bricht den Testlauf ab, falls etwas hängt. */
export function watchdog(seconds) {
  setTimeout(() => {
    console.error(`Abbruch: Test hängt seit ${seconds} s`);
    process.exit(1);
  }, seconds * 1000).unref();
}
