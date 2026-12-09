import { describe, expect, it } from "vitest";
import { pickVoice, type VoiceInfo } from "../src/speech.js";

const v = (name: string, lang: string, localService = true, isDefault = false): VoiceInfo => ({ name, lang, localService, default: isDefault });

describe("pickVoice (Systemstimme)", () => {
  const windows = [
    v("Microsoft Hedda - German (Germany)", "de-DE", true, true),
    v("Microsoft Katja - German (Germany)", "de-DE"),
    v("Microsoft Stefan - German (Germany)", "de-DE"),
    v("Google Deutsch", "de-DE", false),
    v("Microsoft Zira - English (United States)", "en-US"),
  ];

  it("nimmt die Standardstimme nur als letzten Ausweg", () => {
    expect(pickVoice(windows, "de-DE")?.name).toMatch(/Katja/);
    expect(pickVoice([windows[0]!], "de-DE")?.name).toMatch(/Hedda/);
  });

  it("bevorzugt Natural-Stimmen, auf dem Gerät vor online", () => {
    const edge = [...windows, v("Microsoft Katja Online (Natural) - German (Germany)", "de-DE", false), v("Microsoft Conrad Online (Natural) - German (Germany)", "de-DE", false)];
    expect(pickVoice(edge, "de-DE")?.name).toMatch(/Katja Online \(Natural\)/);
    expect(pickVoice([...edge, v("Microsoft Seraphina (Natural)", "de-DE", true)], "de-DE")?.name).toBe("Microsoft Seraphina (Natural)");
  });

  it("nimmt nie andere Online-Stimmen und nie eine fremde Sprache", () => {
    expect(pickVoice([v("Google Deutsch", "de-DE", false)], "de-DE")).toBeNull();
    expect(pickVoice([windows[4]!], "de-DE")).toBeNull();
    expect(pickVoice([v("Anna", "de_AT")], "de-DE")?.name).toBe("Anna");
  });
});
