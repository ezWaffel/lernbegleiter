import { readFile } from "node:fs/promises";
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";

/**
 * PHASE 0 - Durchstich. Ein Werkzeug, ein Widget, ein gesprochener Satz.
 * Beweist (oder widerlegt), dass im sandboxed iframe des Hosts Ton erlaubt ist.
 */
const URI = "ui://lernbegleiter/audio-check.html";

export function createPhase0Server(): McpServer {
  const server = new McpServer({ name: "lernbegleiter-phase0", version: "0.1.0" });

  registerAppTool(
    server,
    "audio_check",
    {
      title: "Ton testen",
      description: "Zeigt einen Satz im Chat und liest ihn auf Knopfdruck vor. Nur zum Testen, ob Ton erlaubt ist.",
      inputSchema: { text: z.string().max(300).optional().describe("Der Satz, der vorgelesen wird.") },
      annotations: { readOnlyHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: URI } },
    },
    async ({ text }) => ({
      content: [{ type: "text", text: `Der Ton-Test wird angezeigt: ${text ?? "Standardsatz"}` }],
    }),
  );

  registerAppResource(server, "Ton-Test", URI, { description: "Liest einen Satz vor." }, async () => ({
    contents: [
      {
        uri: URI,
        mimeType: RESOURCE_MIME_TYPE,
        text: await readFile(new URL("./phase0/index.html", import.meta.url), "utf8"),
      },
    ],
  }));

  return server;
}
