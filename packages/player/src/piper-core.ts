/**
 * Der Rechenteil der Thorsten-Stimme. Läuft am liebsten in einem Web Worker; die Funktion ist
 * deshalb in sich geschlossen (kein Zugriff auf Importe oder Variablen außerhalb), denn für den
 * Worker wird ihr Quelltext in eine eigene Datei geschrieben.
 *
 * Nachrichten an den Kern:   { id, type: "load", voiceId } | { id, type: "synth", voiceId, text } | { id, type: "ping" }
 * Antworten:                 { id, type: "progress", loaded, total } | { id, type: "done", wav? } | { id, type: "error", message }
 */
export interface CoreScope {
  onmessage: ((event: { data: unknown }) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
}

export function piperCore(scope: CoreScope): void {
  // jsdelivr "+esm": die Wege über esm.sh und piper-tts-web sind bekanntermaßen kaputt.
  const VITS = "https://cdn.jsdelivr.net/npm/@diffusionstudio/vits-web@1.0.3/+esm";
  // Genau diese Adresse lädt vits-web selbst nach; so teilen wir uns dieselbe Modul-Instanz.
  const ORT = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/+esm";
  const DB_NAME = "lernbegleiter-stimmen";
  const STORE = "dateien";

  // ---- IndexedDB ----
  let dbPromise: Promise<IDBDatabase> | null = null;
  const db = (): Promise<IDBDatabase> =>
    (dbPromise ??= new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
  const run = async <T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const store = (await db()).transaction(STORE, mode).objectStore(STORE);
    return new Promise((resolve, reject) => {
      const req = work(store);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  };
  const idbGet = (name: string) => run<Blob | undefined>("readonly", (s) => s.get(name) as IDBRequest<Blob | undefined>);
  const idbPut = (name: string, blob: Blob) => run("readwrite", (s) => s.put(blob, name));
  const idbDelete = (name: string) => run("readwrite", (s) => s.delete(name));
  const idbKeys = () => run<IDBValidKey[]>("readonly", (s) => s.getAllKeys());

  /**
   * vits-web speichert im Origin Private File System, und zwar im Ordner "piper". Diesen einen
   * Ordner leiten wir nach IndexedDB um; alles andere bleibt, wie es war.
   */
  function installStorageShim(): void {
    const notFound = () => new DOMException("Nicht gespeichert", "NotFoundError");
    const fileHandle = (name: string) => ({
      kind: "file",
      name,
      async getFile() {
        const blob = await idbGet(name);
        if (!blob) throw notFound();
        return new File([blob], name, { type: blob.type });
      },
      async createWritable() {
        const parts: BlobPart[] = [];
        return {
          async write(data: BlobPart) {
            parts.push(data);
          },
          async close() {
            await idbPut(name, new Blob(parts));
          },
        };
      },
      async remove() {
        await idbDelete(name);
      },
    });
    const piperDir = {
      kind: "directory",
      name: "piper",
      async getFileHandle(name: string, options?: { create?: boolean }) {
        if (!options?.create && !(await idbGet(name))) throw notFound();
        return fileHandle(name);
      },
      async removeEntry(name: string) {
        await idbDelete(name);
      },
      async remove() {
        for (const key of await idbKeys()) await idbDelete(String(key));
      },
      async *keys() {
        for (const key of await idbKeys()) yield String(key);
      },
    };
    const nav = navigator as Navigator & { storage?: StorageManager };
    const storage = nav.storage ?? ({} as StorageManager);
    const original = typeof storage.getDirectory === "function" ? storage.getDirectory.bind(storage) : null;
    const root = {
      async getDirectoryHandle(name: string, options?: { create?: boolean }) {
        if (name === "piper") return piperDir;
        if (!original) throw notFound();
        return (await original()).getDirectoryHandle(name, options);
      },
    };
    Object.defineProperty(storage, "getDirectory", { configurable: true, value: async () => root });
    if (!nav.storage) Object.defineProperty(nav, "storage", { configurable: true, value: storage });
  }

  type Tts = {
    stored(): Promise<string[]>;
    download(voiceId: string, cb?: (p: { loaded: number; total: number }) => void): Promise<void>;
    predict(config: { text: string; voiceId: string }): Promise<Blob>;
  };
  let ttsPromise: Promise<Tts> | null = null;
  const tts = (): Promise<Tts> =>
    (ttsPromise ??= (async () => {
      installStorageShim();
      // vits-web erzeugt für jeden Satz das Modell neu (63 MB). Einmal reicht: gleiche Größe, gleiches Modell.
      const ort = (await import(/* @vite-ignore */ ORT)) as { InferenceSession: { create: (...a: unknown[]) => Promise<unknown> } };
      try {
        const create = ort.InferenceSession.create.bind(ort.InferenceSession);
        const sessions = new Map<number, Promise<unknown>>();
        ort.InferenceSession.create = (model: unknown, ...rest: unknown[]) => {
          if (!(model instanceof ArrayBuffer)) return create(model, ...rest);
          const known = sessions.get(model.byteLength);
          if (known) return known;
          const made = create(model, ...rest);
          sessions.set(model.byteLength, made);
          made.catch(() => sessions.delete(model.byteLength));
          return made;
        };
      } catch {
        /* geht auch ohne, nur langsamer */
      }
      return (await import(/* @vite-ignore */ VITS)) as Tts;
    })());

  const reply = (message: Record<string, unknown>, transfer?: Transferable[]) => scope.postMessage(message, transfer);
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  async function handle(m: { id: number; type: string; voiceId?: string; text?: string }): Promise<void> {
    try {
      if (m.type === "ping") return reply({ id: m.id, type: "done" });
      // Erst prüfen, ob hier WebAssembly erlaubt ist (eine strenge CSP verbietet es), bevor 90 MB geladen werden.
      await WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
      const t = await tts();
      const voiceId = m.voiceId ?? "de_DE-thorsten-medium";
      if (m.type === "load") {
        if (!(await t.stored()).includes(voiceId)) {
          await t.download(voiceId, (p) => reply({ id: m.id, type: "progress", loaded: p.loaded, total: p.total }));
          // download() wartet nicht aufs Speichern. Ohne diese Pause lädt der erste Satz alles noch einmal.
          for (let i = 0; i < 100 && !(await t.stored()).includes(voiceId); i++) await sleep(100);
        }
        return reply({ id: m.id, type: "done" });
      }
      if (m.type === "synth") {
        const wav = await (await t.predict({ text: m.text ?? "", voiceId })).arrayBuffer();
        return reply({ id: m.id, type: "done", wav }, [wav]);
      }
      reply({ id: m.id, type: "error", message: `Unbekannter Auftrag ${m.type}` });
    } catch (error) {
      reply({ id: m.id, type: "error", message: String((error as Error)?.message ?? error) });
    }
  }

  // Ein Auftrag nach dem anderen: Laden vor dem ersten Satz, Sätze in Reihenfolge.
  let queue: Promise<void> = Promise.resolve();
  scope.onmessage = (event) => {
    const m = event.data as { id: number; type: string };
    if (m.type === "ping") void handle(m);
    else queue = queue.then(() => handle(m));
  };
}
