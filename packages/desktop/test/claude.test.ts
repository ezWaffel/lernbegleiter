import { describe, expect, it } from "vitest";
import { claudeArgs, classifyError, isMissingSession, StreamParser } from "../src/main/claude.js";

const line = (m: unknown) => JSON.stringify(m);

describe("StreamParser (Ausgabe von Claude Code)", () => {
  it("meldet Bereitschaft und eine fehlgeschlagene Verbindung zum Player", () => {
    const p = new StreamParser();
    expect(p.line(line({ type: "system", subtype: "init", session_id: "abc", mcp_servers: [{ name: "lernbegleiter", status: "connected" }] }))).toEqual([{ type: "status", state: "ready" }]);
    expect(p.sessionId).toBe("abc");
    const bad = new StreamParser().line(line({ type: "system", subtype: "init", mcp_servers: [{ name: "lernbegleiter", status: "failed" }] }));
    expect(bad.some((e) => e.type === "problem")).toBe(true);
  });

  it("zählt beim Schreiben einer Erklärung die Schritte mit", () => {
    const p = new StreamParser();
    p.line(line({ type: "stream_event", event: { type: "message_start", message: { id: "m1" } } }));
    const start = p.line(line({ type: "stream_event", event: { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "t1", name: "mcp__lernbegleiter__show_explanation" } } }));
    expect(start[0]).toMatchObject({ type: "tool", phase: "start", detail: "Claude zeichnet die Erklärung" });
    const d = (json: string) => p.line(line({ type: "stream_event", event: { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: json } } }));
    expect(d('{"topic":"x","steps":[{"id":"s1","sa')).toEqual([]);
    expect(d('y":"a"},{"id":"s2","say":"b"}').filter((e) => e.type === "tool")).toEqual([{ type: "tool", toolId: "t1", name: "mcp__lernbegleiter__show_explanation", phase: "progress", steps: 2 }]);
    const done = p.line(line({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: "ok" }], is_error: false }] } }));
    expect(done[0]).toMatchObject({ type: "tool", phase: "done", isError: false, name: "mcp__lernbegleiter__show_explanation" });
  });

  it("gibt fertige Schritte schon weiter, während Claude noch schreibt", () => {
    const p = new StreamParser();
    p.line(line({ type: "stream_event", event: { type: "message_start", message: { id: "m1" } } }));
    p.line(line({ type: "stream_event", event: { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "t1", name: "mcp__lernbegleiter__show_explanation" } } }));
    const d = (json: string) => p.line(line({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: json } } })).filter((e) => e.type === "draft");
    expect(d('{"topic":"Bubble{sort}","steps":[{"id":"s1","say":"a }","draw":[{"type":"rect"')).toEqual([]);
    expect(d(',"id":"r","x":1,"y":2,"w":3,"h":4}]}')).toEqual([{ type: "draft", toolId: "t1", tool: "show_explanation", topic: "Bubble{sort}", steps: [{ id: "s1", say: "a }", draw: [{ type: "rect", id: "r", x: 1, y: 2, w: 3, h: 4 }] }] }]);
    expect(d(',{"id":"s2","say":"b"')).toEqual([]);
    const two = d("}]}");
    expect(two).toHaveLength(1);
    expect((two[0] as { steps: unknown[] }).steps).toHaveLength(2);
    // Eine Antwort: afterStepId und playerId kommen mit.
    p.line(line({ type: "stream_event", event: { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "t2", name: "mcp__lernbegleiter__insert_steps" } } }));
    const q = p.line(line({ type: "stream_event", event: { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"playerId":"p1","afterStepId":"s2","steps":[{"id":"q1","say":"x"},' } } }));
    expect(q.find((e) => e.type === "draft")).toEqual({ type: "draft", toolId: "t2", tool: "insert_steps", afterStepId: "s2", playerId: "p1", steps: [{ id: "q1", say: "x" }] });
    // Andere Werkzeuge nicht.
    p.line(line({ type: "stream_event", event: { type: "content_block_start", index: 2, content_block: { type: "tool_use", id: "t3", name: "mcp__lernbegleiter__get_player_state" } } }));
    expect(p.line(line({ type: "stream_event", event: { type: "content_block_delta", index: 2, delta: { type: "input_json_delta", partial_json: '{"playerId":"p1"}' } } }))).toEqual([]);
  });

  it("gibt Text stückweise und am Ende vollständig weiter", () => {
    const p = new StreamParser();
    p.line(line({ type: "stream_event", event: { type: "message_start", message: { id: "m2" } } }));
    expect(p.line(line({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hal" } } }))).toEqual([{ type: "text-delta", messageId: "m2", text: "Hal" }]);
    expect(p.line(line({ type: "assistant", message: { id: "m2", content: [{ type: "text", text: "Hallo" }] } }))).toEqual([{ type: "text", messageId: "m2", text: "Hallo" }]);
  });

  it("erkennt Fehler am Ende einer Runde", () => {
    const events = new StreamParser().line(line({ type: "result", subtype: "success", is_error: true, result: "Invalid API key · Please run /login" }));
    expect(events).toContainEqual({ type: "problem", kind: "login", message: "Invalid API key · Please run /login" });
    expect(events).toContainEqual({ type: "turn-end", ok: false, error: "Invalid API key · Please run /login" });
    expect(new StreamParser().line("kein json")).toEqual([]);
  });

  it("ordnet Fehlermeldungen ein", () => {
    expect(classifyError("Not logged in")).toBe("login");
    expect(classifyError("Claude AI usage limit reached")).toBe("limit");
    expect(classifyError("irgendwas")).toBe("other");
  });
});

describe("Start von Claude Code", () => {
  it("gibt Claude nur die drei Werkzeuge, keine eigenen und keine fremden MCP-Server", () => {
    const a = claudeArgs({ mcpConfig: "m.json", systemPrompt: "p.md" });
    expect(a[a.indexOf("--tools") + 1]).toBe("");
    expect(a).toContain("--strict-mcp-config");
    expect(a.slice(a.indexOf("--allowedTools") + 1, a.indexOf("--allowedTools") + 4)).toEqual([
      "mcp__lernbegleiter__show_explanation",
      "mcp__lernbegleiter__insert_steps",
      "mcp__lernbegleiter__get_player_state",
    ]);
    expect(a[a.indexOf("--permission-mode") + 1]).toBe("dontAsk");
    expect(a).not.toContain("--resume");
    expect(a).not.toContain("--model");
    expect(claudeArgs({ mcpConfig: "m", systemPrompt: "p" }, "sonnet")).toContain("sonnet");
  });

  it("setzt ein gespeichertes Gespräch mit --resume fort", () => {
    const a = claudeArgs({ mcpConfig: "m", systemPrompt: "p" }, undefined, "abc-123");
    expect(a[a.indexOf("--resume") + 1]).toBe("abc-123");
    // Claude Code muss die Sitzung speichern dürfen, sonst gibt es später nichts fortzusetzen.
    expect(a).not.toContain("--no-session-persistence");
  });

  it("erkennt, wenn es die Sitzung zum Fortsetzen nicht mehr gibt", () => {
    expect(isMissingSession("No conversation found with session ID: abc")).toBe(true);
    expect(isMissingSession("Invalid API key")).toBe(false);
  });
});
