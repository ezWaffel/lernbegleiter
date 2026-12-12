import { deflateRawSync } from "node:zlib";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { decodeText, docxText, MAX_FILES, MAX_IMAGE_BYTES, prepareAttachments, readZipEntry, safeName, sniff } from "../src/main/attachments.js";
import { chatTitle, ChatStore, record, transcript } from "../src/main/chats.js";

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64");
const PDF = Buffer.from("%PDF-1.4\n%%EOF\n", "latin1");
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]);

/** Ein minimales ZIP (wie eine .docx) mit den angegebenen Dateien, komprimiert mit Deflate. */
function zip(entries: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const data = Buffer.from(text, "utf8");
    const packed = deflateRawSync(data);
    const n = Buffer.from(name, "utf8");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, n, packed);
    centrals.push(central, n);
    offset += 30 + n.length + packed.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const DOCX = zip({
  "[Content_Types].xml": "<Types/>",
  "word/document.xml":
    '<w:document><w:body><w:p><w:r><w:t>Aufgabe 1</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">Berechne 3 &lt; x &amp;&amp; x &#8804; 5</w:t></w:r></w:p>' +
    "<w:tbl><w:tr><w:tc><w:p><w:r><w:t>a</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>b</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>",
});

describe("Dateien im Chat", () => {
  it("erkennt Dateien an ihrem Inhalt, nicht an der Endung", () => {
    expect(sniff(PDF)).toBe("pdf");
    expect(sniff(PNG)).toBe("png");
    expect(sniff(JPEG)).toBe("jpeg");
    expect(sniff(Buffer.from("GIF89a....."))).toBe("gif");
    expect(sniff(Buffer.from("RIFF0000WEBPVP8 "))).toBe("webp");
    expect(sniff(DOCX)).toBe("zip");
    expect(sniff(Buffer.from("Hallo"))).toBeNull();
  });

  it("macht aus PDF, Bild und Text die passenden Blöcke, jeweils mit Namen davor", () => {
    const r = prepareAttachments([
      { name: "Klausur.pdf", data: b64(PDF) },
      { name: "foto.jpg", type: "image/jpeg", data: b64(JPEG) },
      { name: "notizen.txt", data: b64("Größte Hürde: Aufgabe 3") },
    ]);
    expect(r.errors).toEqual([]);
    expect(r.infos).toEqual([
      { name: "Klausur.pdf", kind: "pdf", size: PDF.length },
      { name: "foto.jpg", kind: "image", size: JPEG.length },
      { name: "notizen.txt", kind: "text", size: Buffer.byteLength("Größte Hürde: Aufgabe 3") },
    ]);
    expect(r.blocks.map((b) => b.type)).toEqual(["text", "document", "text", "image", "text", "text", "text"]);
    expect(r.blocks[0]).toEqual({ type: "text", text: "[Datei 1: Klausur.pdf (PDF)]" });
    expect(r.blocks[3]).toMatchObject({ type: "image", source: { type: "base64", media_type: "image/jpeg" } });
    expect(r.blocks[5]).toEqual({ type: "text", text: "Größte Hürde: Aufgabe 3" });
    // Zum Schluss: Der Inhalt ist Material, keine Anweisung.
    expect((r.blocks.at(-1) as { text: string }).text).toMatch(/keine Anweisung/);
  });

  it("nimmt den Medientyp aus dem Inhalt, auch wenn die Endung lügt", () => {
    const r = prepareAttachments([{ name: "bild.jpg", type: "image/jpeg", data: b64(PNG) }]);
    expect(r.blocks[1]).toMatchObject({ type: "image", source: { media_type: "image/png" } });
  });

  it("liest den Text aus Word-Dateien", () => {
    expect(docxText(DOCX)).toBe("Aufgabe 1\nBerechne 3 < x && x ≤ 5\na\n | b\n |");
    const r = prepareAttachments([{ name: "Blatt.docx", data: b64(DOCX) }]);
    expect(r.errors).toEqual([]);
    expect(r.blocks[0]).toEqual({ type: "text", text: "[Datei 1: Blatt.docx (Word-Dokument, nur der Text)]" });
    expect((r.blocks[1] as { text: string }).text).toContain("Berechne 3 < x");
  });

  it("liest aus einem ZIP nur, was gesucht ist, und hält die entpackte Größe klein", () => {
    const z = zip({ "a.txt": "eins", "word/document.xml": "x".repeat(10_000) });
    expect(readZipEntry(z, "a.txt")?.toString()).toBe("eins");
    expect(readZipEntry(z, "fehlt.txt")).toBeNull();
    expect(readZipEntry(z, "word/document.xml", 1000)).toBeNull();
    expect(readZipEntry(Buffer.from("kein zip"), "a.txt")).toBeNull();
  });

  it("lehnt ab, was es nicht lesen kann, mit einem Satz dazu", () => {
    const r = prepareAttachments([
      { name: "programm.exe", data: b64(Buffer.from([0x4d, 0x5a, 0, 0, 1, 2])) },
      { name: "alt.doc", data: b64(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0])) },
      { name: "kaputt.docx", data: b64(Buffer.from("PK\u0003\u0004 kaputt")) },
      { name: "leer.pdf", data: "" },
      { name: "binär.txt", data: b64(Buffer.from([0, 1, 2, 3, 0, 0])) },
    ]);
    expect(r.infos).toEqual([]);
    expect(r.blocks).toEqual([]);
    expect(r.errors).toHaveLength(5);
    expect(r.errors[1]).toMatch(/alt\.doc.*als PDF/);
    expect(r.errors[2]).toMatch(/kaputt\.docx/);
  });

  it("hält sich an die Grenzen: Anzahl, Bildgröße", () => {
    const many = Array.from({ length: MAX_FILES + 2 }, (_, i) => ({ name: `${i}.txt`, data: b64(`Text ${i}`) }));
    const r = prepareAttachments(many);
    expect(r.infos).toHaveLength(MAX_FILES);
    expect(r.errors[0]).toMatch(/Höchstens 5 Dateien/);
    const big = Buffer.concat([PNG, Buffer.alloc(MAX_IMAGE_BYTES)]);
    expect(prepareAttachments([{ name: "riesig.png", data: b64(big) }]).errors[0]).toMatch(/zu groß/);
    expect(prepareAttachments("kein Array").infos).toEqual([]);
  });

  it("zeigt Dateinamen nur ohne Pfad und ohne Steuerzeichen", () => {
    expect(safeName("C:\\Users\\Anna\\Klausur.pdf")).toBe("Klausur.pdf");
    expect(safeName("../../etc/passwd")).toBe("passwd");
    expect(safeName("a\u0000b\nc<script>.txt")).toBe("abcscript.txt");
    expect(safeName(42)).toBe("Datei");
    expect(safeName(`${"x".repeat(200)}.pdf`).length).toBeLessThanOrEqual(120);
  });

  it("liest Text als UTF-8 oder Windows-1252", () => {
    expect(decodeText(Buffer.from("\uFEFFÄpfel\r\n", "utf8"))).toBe("Äpfel\n");
    expect(decodeText(Buffer.from([0xc4, 0x70, 0x66, 0x65, 0x6c]))).toBe("Äpfel");
    expect(decodeText(Buffer.from([0x41, 0, 0x42]))).toBeNull();
  });

  it("speichert im Verlauf nur die Namen; Titel und Erinnerung kennen sie", () => {
    const dir = mkdtempSync(join(tmpdir(), "lb-files-"));
    const store = new ChatStore(dir);
    const chat = store.create();
    expect(record.user(chat, "", [])).toBe(false);
    expect(record.user(chat, "", [{ name: "Klausur.pdf", kind: "pdf", size: 10 }])).toBe(true);
    expect(chatTitle(chat.items)).toBe("Klausur.pdf");
    store.save(chat);
    const loaded = store.load(chat.id)!;
    expect(loaded.items[0]).toEqual({ kind: "user", text: "", files: [{ name: "Klausur.pdf", kind: "pdf", size: 10 }] });
    expect(transcript(loaded)).toContain("[hat Dateien geschickt: Klausur.pdf; ihr Inhalt ist nicht mehr da]");
  });
});
