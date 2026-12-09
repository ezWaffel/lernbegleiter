/**
 * Ein kleiner MCP-Apps-Host, der sich an die Spezifikation hält: Das Widget läuft in einem
 * iframe auf fremder Herkunft mit sandbox-Attribut und der Standard-CSP. So lässt sich die ganze
 * Kette (Werkzeugaufruf, Widget, Rückmeldung) ohne Claude prüfen.
 */
import { AppBridge, buildAllowAttribute, PostMessageTransport, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/app-bridge";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult, Tool } from "@modelcontextprotocol/sdk/types.js";

const params = new URLSearchParams(location.search);
const mcpUrl = params.get("mcp") ?? "http://127.0.0.1:3400/mcp";
const sandboxUrl = params.get("sandbox") ?? "http://localhost:3402/sandbox.html";
const theme = params.get("theme") === "dark" ? "dark" : "light";
document.documentElement.style.colorScheme = theme;

const chat = document.getElementById("chat")!;
const say = (text: string, who = "app") => {
  const el = document.createElement("div");
  el.className = `zeile ${who}`;
  el.textContent = text;
  chat.append(el);
};

const protocol = {
  messages: [] as unknown[],
  modelContext: null as unknown,
  toolCallsFromApp: [] as string[],
  errors: [] as string[],
};

const client = new Client({ name: "chat-simulator", version: "0.1.0" });
await client.connect(new StreamableHTTPClientTransport(new URL(mcpUrl)));
const tools = new Map<string, Tool>((await client.listTools()).tools.map((t) => [t.name, t]));

const visibility = (t: Tool | undefined): string[] =>
  ((t?._meta?.ui as { visibility?: string[] } | undefined)?.visibility ?? ["model", "app"]);
const modelTools = [...tools.values()].filter((t) => visibility(t).includes("model"));

async function showWidget(uri: string, args: Record<string, unknown>, result: Promise<CallToolResult>): Promise<void> {
  const res = await client.readResource({ uri });
  const content = res.contents[0];
  if (!content || content.mimeType !== RESOURCE_MIME_TYPE) throw new Error(`Keine MCP-App-Ressource: ${uri}`);
  const html = "text" in content ? content.text : atob(content.blob);
  const csp = (content._meta?.ui as { csp?: Record<string, string[]> } | undefined)?.csp;

  const iframe = document.createElement("iframe");
  iframe.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms");
  iframe.allow = buildAllowAttribute(undefined);
  const ready = new Promise<void>((resolve) => {
    addEventListener("message", function once(e) {
      if (e.source === iframe.contentWindow && e.data?.method === "ui/notifications/sandbox-proxy-ready") {
        removeEventListener("message", once);
        resolve();
      }
    });
  });
  iframe.src = sandboxUrl;
  chat.append(iframe);
  await ready;

  const bridge = new AppBridge(
    client,
    { name: "chat-simulator", version: "0.1.0" },
    { serverTools: {}, openLinks: {}, logging: {}, updateModelContext: { text: {} }, message: { text: {} } },
    { hostContext: { theme, displayMode: "inline", platform: "web", locale: "de-DE" } },
  );
  const initialized = new Promise<void>((resolve) => {
    bridge.oninitialized = () => resolve();
  });
  bridge.onsizechange = ({ height }) => {
    if (height) iframe.style.height = `${height}px`;
  };
  bridge.onmessage = async (p) => {
    protocol.messages.push(p);
    const text = p.content.map((c) => (c.type === "text" ? c.text : "")).join("\n");
    say(text, "user");
    return {};
  };
  bridge.onupdatemodelcontext = async (p) => {
    protocol.modelContext = p;
    return {};
  };
  bridge.oncalltool = async (p) => {
    protocol.toolCallsFromApp.push(p.name);
    if (!visibility(tools.get(p.name)).includes("app")) throw new Error(`Werkzeug ${p.name} ist für das Widget nicht freigegeben`);
    return (await client.callTool(p)) as CallToolResult;
  };
  await bridge.connect(new PostMessageTransport(iframe.contentWindow!, iframe.contentWindow!));
  await bridge.sendSandboxResourceReady({ html, sandbox: "allow-scripts allow-same-origin allow-forms", ...(csp ? { csp } : {}) });
  await initialized;
  await bridge.sendToolInput({ arguments: args });
  result.then(
    (r) => bridge.sendToolResult(r),
    (e) => bridge.sendToolCancelled({ reason: String(e) }),
  );
}

async function callTool(name: string, args: Record<string, unknown>): Promise<CallToolResult> {
  const tool = tools.get(name);
  say(`Claude ruft ${name} auf`);
  const result = client.callTool({ name, arguments: args }) as Promise<CallToolResult>;
  const uri = (tool?._meta?.ui as { resourceUri?: string } | undefined)?.resourceUri;
  const shown = uri ? showWidget(uri, args, result) : Promise.resolve();
  const value = await result;
  await shown;
  say(value.content.map((c) => (c.type === "text" ? c.text : `[${c.type}]`)).join("\n"));
  return value;
}

const select = document.getElementById("tool") as HTMLSelectElement;
for (const t of modelTools) select.append(new Option(t.name, t.name));
document.getElementById("form")!.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = (document.getElementById("args") as HTMLTextAreaElement).value || "{}";
  try {
    void callTool(select.value, JSON.parse(text)).catch((err) => say(`Fehler: ${err}`));
  } catch (err) {
    say(`Das ist kein gültiges JSON: ${err}`);
  }
});

Object.assign(window, { host: { callTool, protocol, tools: [...tools.values()] } });
