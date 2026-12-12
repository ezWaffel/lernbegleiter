/**
 * Dateien an eine Nachricht hängen: Büroklammer, Ziehen und Ablegen, Einfügen aus der Zwischenablage.
 * Große Fotos werden hier schon verkleinert (Claude nimmt höchstens 5 MB je Bild und sieht ohnehin
 * nicht mehr als etwa 1600 Pixel). Geprüft wird alles noch einmal im Hintergrundprozess.
 */
import type { Attachment, AttachmentInfo } from "../shared.js";

export const MAX_FILES = 5;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_TOTAL_BYTES = 22 * 1024 * 1024;
/** Fotos werden ab dieser Größe oder Kantenlänge verkleinert. */
const IMAGE_SHRINK_BYTES = 3.5 * 1024 * 1024;
const IMAGE_MAX_EDGE = 1600;

const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp"]);
const TEXT_EXT = new Set(
  "txt md markdown csv tsv json xml html htm tex bib py js ts jsx tsx java c h cpp hpp cs go rs rb php sql sh bat ps1 yaml yml ini toml log r m kt swift lua pl".split(" "),
);

export type FileKind = AttachmentInfo["kind"];

const ext = (name: string) => /\.([a-z0-9]{1,10})$/i.exec(name)?.[1]?.toLowerCase() ?? "";

/** Welche Art eine Datei hat, nach Endung und Typ. null: Das kann der Lernbegleiter nicht lesen. */
export function kindOf(file: { name: string; type: string }): FileKind | null {
  const e = ext(file.name);
  if (e === "pdf" || file.type === "application/pdf") return "pdf";
  if (IMAGE_EXT.has(e) || /^image\/(png|jpeg|gif|webp)$/.test(file.type)) return "image";
  if (e === "docx" || TEXT_EXT.has(e) || (!e && file.type.startsWith("text/"))) return "text";
  return null;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Byte`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

const ICONS: Record<FileKind, string> = {
  pdf: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/><path d="M14 2v5h6"/><path d="M8 13h8M8 17h5"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
  text: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/><path d="M14 2v5h6"/><path d="M8 13h8M8 17h8M8 9h2"/>',
};

/** Ein Kärtchen für eine Datei: Symbol, Name, Größe. */
export function fileChip(info: { name: string; kind: FileKind; size?: number }, tag: "li" | "span" = "li"): HTMLElement {
  const el = document.createElement(tag);
  el.className = "file";
  el.title = info.name;
  el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[info.kind]}</svg>`;
  const name = document.createElement("span");
  name.className = "name";
  name.textContent = info.name;
  el.append(name);
  if (info.size) {
    const size = document.createElement("span");
    size.className = "size";
    size.textContent = formatSize(info.size);
    el.append(size);
  }
  return el;
}

function readBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => reject(r.error ?? new Error("Datei nicht lesbar"));
    r.readAsDataURL(blob);
  });
}

/** Verkleinert ein großes Foto auf höchstens IMAGE_MAX_EDGE Pixel (JPEG). Kleine Bilder bleiben, wie sie sind. */
async function shrinkImage(file: File): Promise<{ blob: Blob; name: string }> {
  if (file.type === "image/gif") return { blob: file, name: file.name };
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { blob: file, name: file.name };
  }
  const scale = Math.min(1, IMAGE_MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size <= IMAGE_SHRINK_BYTES) {
    bitmap.close();
    return { blob: file, name: file.name };
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d")!;
  // Durchsichtiges (PNG) bekommt weißen Grund, sonst wird es im JPEG schwarz.
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
  if (!blob) return { blob: file, name: file.name };
  return { blob, name: file.name.replace(/\.[a-z0-9]+$/i, "") + ".jpg" };
}

interface Pending {
  id: number;
  name: string;
  kind: FileKind;
  size: number;
  ready: Promise<Attachment | null>;
}

export interface Attacher {
  /** Nimmt Dateien auf; gibt für jede abgelehnte einen Satz zurück. */
  add(files: Iterable<File>): string[];
  count(): number;
  /** Alle Dateien, fertig gelesen; danach ist die Liste leer. */
  take(): Promise<{ files: Attachment[]; infos: { name: string; kind: FileKind }[]; errors: string[] }>;
  clear(): void;
}

export function setupAttachments(list: HTMLElement, onChange: () => void = () => {}): Attacher {
  let pending: Pending[] = [];
  let next = 1;
  const errorsWhileReading: string[] = [];

  function render(): void {
    list.replaceChildren(
      ...pending.map((p) => {
        const li = fileChip(p);
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "remove";
        remove.setAttribute("aria-label", `${p.name} entfernen`);
        remove.title = "Entfernen";
        remove.textContent = "×";
        remove.addEventListener("click", () => {
          pending = pending.filter((q) => q.id !== p.id);
          render();
        });
        li.append(remove);
        if (p.kind === "image") {
          li.classList.add("loading");
          void p.ready.then(() => li.classList.remove("loading"));
        }
        return li;
      }),
    );
    list.hidden = pending.length === 0;
    onChange();
  }

  return {
    add(files) {
      const errors: string[] = [];
      for (const file of files) {
        const kind = kindOf(file);
        if (!kind) {
          const e = ext(file.name);
          const hint = ["doc", "odt", "ppt", "pptx", "pages", "key"].includes(e) ? " Speichere sie als PDF und häng sie dann an." : e === "heic" || e === "heif" ? " Speichere das Foto als JPG und häng es dann an." : "";
          errors.push(`„${file.name}“ kann der Lernbegleiter nicht lesen. Möglich sind PDF, Fotos (PNG, JPG, GIF, WebP), Word (.docx) und Textdateien.${hint}`);
          continue;
        }
        if (pending.length >= MAX_FILES) {
          errors.push(`Höchstens ${MAX_FILES} Dateien pro Nachricht. „${file.name}“ ist nicht dabei.`);
          continue;
        }
        if (file.size > MAX_FILE_BYTES && kind !== "image") {
          errors.push(`„${file.name}“ ist mit ${formatSize(file.size)} zu groß (höchstens ${formatSize(MAX_FILE_BYTES)}).`);
          continue;
        }
        if (!file.size) {
          errors.push(`„${file.name}“ ist leer.`);
          continue;
        }
        const total = pending.reduce((s, p) => s + (p.kind === "image" ? 0 : p.size), 0);
        if (kind !== "image" && total + file.size > MAX_TOTAL_BYTES) {
          errors.push(`„${file.name}“ passt nicht mehr in diese Nachricht (zusammen höchstens ${formatSize(MAX_TOTAL_BYTES)}). Schick sie einzeln.`);
          continue;
        }
        const id = next++;
        const p: Pending = {
          id,
          name: file.name,
          kind,
          size: file.size,
          ready: (async () => {
            try {
              const { blob, name } = kind === "image" ? await shrinkImage(file) : { blob: file as Blob, name: file.name };
              return { name, type: blob.type || file.type, data: await readBase64(blob) };
            } catch {
              errorsWhileReading.push(`„${file.name}“ ließ sich nicht lesen.`);
              return null;
            }
          })(),
        };
        pending.push(p);
      }
      render();
      return errors;
    },
    count: () => pending.length,
    async take() {
      const taken = pending;
      pending = [];
      render();
      const read = await Promise.all(taken.map((p) => p.ready));
      const files: Attachment[] = [];
      const infos: { name: string; kind: FileKind }[] = [];
      read.forEach((a, i) => {
        if (!a) return;
        files.push(a);
        infos.push({ name: taken[i]!.name, kind: taken[i]!.kind });
      });
      return { files, infos, errors: errorsWhileReading.splice(0) };
    },
    clear() {
      pending = [];
      render();
    },
  };
}
