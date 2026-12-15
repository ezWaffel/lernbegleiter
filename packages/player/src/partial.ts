/**
 * Liest aus einem JSON-Objekt, das gerade erst entsteht (die Werkzeug-Eingabe, die Claude Stück für
 * Stück schreibt), die Teile, die schon fertig sind: Texte auf oberster Ebene und die vollständigen
 * Einträge einer Liste. So kann der Player den ersten Schritt zeigen, während Claude noch den Rest schreibt.
 */

export interface PartialInput {
  /** Fertige Texte auf oberster Ebene, z. B. topic, afterStepId, playerId. */
  strings: Record<string, string>;
  /** Die vollständigen Einträge der Liste (z. B. steps), in Reihenfolge. */
  items: unknown[];
  /** Die Liste ist geschlossen. */
  itemsDone: boolean;
}

const WS = new Set([" ", "\n", "\r", "\t"]);

function skipWs(s: string, i: number): number {
  while (i < s.length && WS.has(s[i]!)) i++;
  return i;
}

/** Ende (exklusiv) des Strings, der bei `i` mit " beginnt, oder -1, wenn er noch nicht zu ist. */
function stringEnd(s: string, i: number): number {
  for (let j = i + 1; j < s.length; j++) {
    const c = s[j];
    if (c === "\\") j++;
    else if (c === '"') return j + 1;
  }
  return -1;
}

/** Ende (exklusiv) des Werts, der bei `i` beginnt, oder -1, wenn er noch nicht fertig ist. */
function valueEnd(s: string, i: number): number {
  const c = s[i];
  if (c === undefined) return -1;
  if (c === '"') return stringEnd(s, i);
  if (c === "{" || c === "[") {
    let depth = 0;
    for (let j = i; j < s.length; j++) {
      const d = s[j];
      if (d === '"') {
        const e = stringEnd(s, j);
        if (e < 0) return -1;
        j = e - 1;
      } else if (d === "{" || d === "[") depth++;
      else if (d === "}" || d === "]") {
        depth--;
        if (depth === 0) return j + 1;
      }
    }
    return -1;
  }
  // Zahl, true, false, null: fertig erst, wenn danach etwas anderes kommt (sonst fehlen vielleicht noch Ziffern).
  let j = i;
  while (j < s.length && !WS.has(s[j]!) && s[j] !== "," && s[j] !== "}" && s[j] !== "]") j++;
  return j < s.length ? j : -1;
}

function parse(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

/**
 * Liest, was in `json` schon fertig ist. `listKey` ist der Name der Liste, deren Einträge einzeln
 * gebraucht werden. Wirft nie; Unlesbares wird einfach (noch) nicht geliefert.
 */
export function readPartial(json: string, listKey = "steps"): PartialInput {
  const out: PartialInput = { strings: {}, items: [], itemsDone: false };
  let i = skipWs(json, 0);
  if (json[i] !== "{") return out;
  i++;
  for (;;) {
    i = skipWs(json, i);
    const c = json[i];
    if (c === undefined || c === "}") return out;
    if (c === ",") {
      i++;
      continue;
    }
    if (c !== '"') return out;
    const keyEnd = stringEnd(json, i);
    if (keyEnd < 0) return out;
    const key = parse(json.slice(i, keyEnd));
    if (!key.ok || typeof key.value !== "string") return out;
    i = skipWs(json, keyEnd);
    if (json[i] !== ":") return out;
    i = skipWs(json, i + 1);
    if (key.value === listKey && json[i] === "[") {
      i++;
      for (;;) {
        i = skipWs(json, i);
        const d = json[i];
        if (d === undefined) return out;
        if (d === "]") {
          out.itemsDone = true;
          i++;
          break;
        }
        if (d === ",") {
          i++;
          continue;
        }
        const end = valueEnd(json, i);
        if (end < 0) return out;
        const item = parse(json.slice(i, end));
        if (!item.ok) return out;
        out.items.push(item.value);
        i = end;
      }
      continue;
    }
    const end = valueEnd(json, i);
    if (end < 0) return out;
    if (json[i] === '"') {
      const v = parse(json.slice(i, end));
      if (v.ok && typeof v.value === "string") out.strings[key.value] = v.value;
    }
    i = end;
  }
}
