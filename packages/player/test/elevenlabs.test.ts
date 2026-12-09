import { describe, expect, it } from "vitest";
import { ElevenLabsSpeech, explainError, speechRequest } from "../src/elevenlabs.js";

const settings = { apiKey: "sk_test", voiceId: "JBFqnCBsd6RMkjVDRZzb", modelId: "eleven_multilingual_v2" };

describe("ElevenLabs", () => {
  it("baut die Anfrage mit dem Schlüssel im Kopf, nie in der Adresse", () => {
    const { url, init } = speechRequest(settings, "Hallo Welt.");
    expect(url).toBe("https://api.elevenlabs.io/v1/text-to-speech/JBFqnCBsd6RMkjVDRZzb?output_format=mp3_44100_128");
    expect(url).not.toContain("sk_test");
    expect((init.headers as Record<string, string>)["xi-api-key"]).toBe("sk_test");
    expect(JSON.parse(init.body as string)).toEqual({ text: "Hallo Welt.", model_id: "eleven_multilingual_v2" });
    expect(JSON.parse(speechRequest({ ...settings, modelId: "eleven_flash_v2_5" }, "x").init.body as string).language_code).toBe("de");
  });

  it("erklärt Fehler verständlich", () => {
    expect(explainError(401, '{"detail":{"status":"invalid_api_key","message":"Invalid API key"}}')).toMatch(/Schlüssel abgelehnt/);
    expect(explainError(401, '{"detail":{"status":"quota_exceeded","message":"This request exceeds your quota"}}')).toMatch(/Guthaben/);
    expect(explainError(401, '{"detail":{"status":"missing_permissions","message":"missing the permission text_to_speech"}}')).toMatch(/Berechtigung/);
    expect(explainError(404, '{"detail":{"status":"voice_not_found"}}')).toMatch(/Stimme/);
    expect(explainError(500, "kaputt")).toMatch(/500/);
  });

  it("prüft mit einem Probesatz und merkt sich den Fehler", async () => {
    const calls: string[] = [];
    const fake = (async (url: string) => {
      calls.push(url);
      return new Response('{"detail":{"status":"invalid_api_key"}}', { status: 401 });
    }) as unknown as typeof fetch;
    const r = await new ElevenLabsSpeech({ ...settings, apiKey: "sk_falsch", fetch: fake }).check();
    expect(r).toEqual({ ok: false, reason: "ElevenLabs hat den Schlüssel abgelehnt." });
    expect(calls).toHaveLength(1);
    const ok = (async () => new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "audio/mpeg" } })) as unknown as typeof fetch;
    expect(await new ElevenLabsSpeech({ ...settings, fetch: ok }).check()).toEqual({ ok: true });
    expect(await new ElevenLabsSpeech({ ...settings, apiKey: "", fetch: ok }).check()).toMatchObject({ ok: false });
  });

  it("testet gespeicherte Einstellungen nicht noch einmal (das würde Guthaben kosten)", async () => {
    let n = 0;
    const count = (async () => {
      n++;
      return new Response(new Uint8Array([1]));
    }) as unknown as typeof fetch;
    expect(await new ElevenLabsSpeech({ ...settings, apiKey: "sk_anders", fetch: count, trusted: true }).check()).toEqual({ ok: true });
    expect(n).toBe(0);
  });
});
