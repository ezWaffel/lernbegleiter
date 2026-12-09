/**
 * Liefert den Chat-Simulator (127.0.0.1) und den Sandbox-Proxy (localhost, also fremde Herkunft) aus.
 * Direkt gestartet: node test-host/serve.mjs   (der MCP-Server muss schon laufen)
 */
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";

/**
 * CSP genau so gebaut, wie die Spezifikation (2026-01-26) es Hosts vorschreibt: aus den
 * Domains, die die App-Ressource anmeldet. Ohne Angaben: kein Netzwerk, keine fremden Skripte.
 */
const cspFor = (csp = {}) => {
  const r = (csp.resourceDomains ?? []).join(" ");
  const c = (csp.connectDomains ?? []).join(" ");
  return [
    "default-src 'none'",
    `script-src 'self' 'unsafe-inline' ${r}`,
    `style-src 'self' 'unsafe-inline' ${r}`,
    `connect-src 'self' ${c}`,
    `img-src 'self' data: ${r}`,
    `font-src 'self' ${r}`,
    `media-src 'self' data: ${r}`,
    `frame-src ${(csp.frameDomains ?? []).join(" ") || "'none'"}`,
    "object-src 'none'",
    `base-uri ${(csp.baseUriDomains ?? []).join(" ") || "'self'"}`,
  ].join("; ");
};

const proxy = (inject) => `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;overflow:hidden}iframe{width:100%;height:100%;border:0;display:block}</style></head><body><script>
const inner = document.createElement("iframe");
inner.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms");
document.body.append(inner);
addEventListener("message", (e) => {
  if (e.source === parent) {
    if (e.data && e.data.method === "ui/notifications/sandbox-resource-ready") {
      const { html, sandbox, csp } = e.data.params;
      const tag = '<meta http-equiv="Content-Security-Policy" content="' + cspFor(csp).replaceAll('"', "&quot;") + '">';
      if (sandbox) inner.setAttribute("sandbox", sandbox);
      const doc = inner.contentDocument;
      doc.open();
      doc.write(html.replace(/<head>/i, () => "<head>" + tag + ${JSON.stringify(inject).replaceAll("<", "\\x3c")}));
      doc.close();
    } else inner.contentWindow.postMessage(e.data, "*");
  } else if (e.source === inner.contentWindow) parent.postMessage(e.data, "*");
});
${cspFor.toString().replace("(csp = {}) =>", "function cspFor(csp = {})").replace(/^function cspFor\(csp = \{\}\) \{/, "function cspFor(csp = {}) {")}
parent.postMessage({ jsonrpc: "2.0", method: "ui/notifications/sandbox-proxy-ready", params: {} }, "*");
</script></body></html>`;

function listen(port, host, handler) {
  return new Promise((resolve, reject) => {
    const s = createServer(handler);
    s.on("error", reject);
    s.listen(port, host, () => resolve(s));
  });
}

/** inject: wird dem Widget vorangestellt (nur für Tests, z. B. um den Ton stumm zu stellen). */
export async function startTestHost({ hostPort = 3401, sandboxPort = 3402, inject = "" } = {}) {
  const page = await readFile(new URL("../dist/test-host/index.html", import.meta.url));
  const host = await listen(hostPort, "127.0.0.1", (req, res) => {
    if (req.url.split("?")[0] !== "/") return void res.writeHead(404).end();
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page);
  });
  const sandbox = await listen(sandboxPort, "localhost", (req, res) => {
    if (req.url.split("?")[0] !== "/sandbox.html") return void res.writeHead(404).end();
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(proxy(inject));
  });
  return {
    url: `http://127.0.0.1:${host.address().port}/`,
    sandboxUrl: `http://localhost:${sandbox.address().port}/sandbox.html`,
    close: async () => {
      for (const s of [host, sandbox]) {
        s.closeAllConnections();
        await new Promise((r) => s.close(r));
      }
    },
  };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replaceAll("\\", "/").split("/").pop())) {
  const t = await startTestHost();
  console.log(`Chat-Simulator: ${t.url}`);
}
