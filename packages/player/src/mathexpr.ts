/**
 * Ein kleiner, sicherer Rechner für Funktionsterme wie "x^2 - 2" oder "2sin(x) + 1".
 * Kein eval, kein Function(): Der Text wird zerlegt und als Baum aus festen Rechenschritten ausgewertet.
 * Erlaubt: Zahlen, x, pi, e, + - * / ^, Klammern, sin cos tan sqrt abs ln log exp.
 */

export type Fn = (x: number) => number;

const FUNCTIONS: Record<string, (v: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  sqrt: Math.sqrt,
  wurzel: Math.sqrt,
  abs: Math.abs,
  ln: Math.log,
  log: Math.log10,
  lg: Math.log10,
  exp: Math.exp,
};
const CONSTANTS: Record<string, number> = { pi: Math.PI, "π": Math.PI, e: Math.E };
export const MAX_EXPRESSION = 120;

/** Zerlegt zusammengeschriebene Namen wie "xsin" oder "pix" in bekannte Teile. Unbekanntes bleibt ganz. */
function splitName(name: string): string[] {
  const known = ["x", ...Object.keys(CONSTANTS), ...Object.keys(FUNCTIONS)];
  if (known.includes(name)) return [name];
  const parts: string[] = [];
  let rest = name;
  while (rest) {
    const hit = known.filter((k) => rest.startsWith(k)).sort((a, b) => b.length - a.length)[0];
    if (!hit) return [name];
    parts.push(hit);
    rest = rest.slice(hit.length);
  }
  return parts;
}

type Token = { kind: "num"; value: number } | { kind: "name"; value: string } | { kind: "op"; value: string };

function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const num = /^(\d+(?:[.,]\d+)?|[.,]\d+)(?:e[+-]?\d+)?/i.exec(src.slice(i));
    if (num) {
      tokens.push({ kind: "num", value: Number(num[0].replace(",", ".")) });
      i += num[0].length;
      continue;
    }
    const name = /^(?:[a-zA-Zäöü]+|π)/.exec(src.slice(i));
    if (name) {
      for (const value of splitName(name[0].toLowerCase())) tokens.push({ kind: "name", value });
      i += name[0].length;
      continue;
    }
    if (src.startsWith("**", i)) {
      tokens.push({ kind: "op", value: "^" });
      i += 2;
      continue;
    }
    const op = { "−": "-", "·": "*", "⋅": "*", "×": "*", ":": "/", "÷": "/", "[": "(", "]": ")" }[c] ?? c;
    if (!"+-*/^()".includes(op)) throw new Error(`Zeichen "${c}" ist nicht erlaubt.`);
    tokens.push({ kind: "op", value: op });
    i++;
  }
  return tokens;
}

/** Ein Knoten des Rechenbaums: wertet sich für ein gegebenes x aus. */
type Node = (x: number) => number;

/** Übersetzt einen Term in eine Funktion. Wirft mit einer verständlichen Meldung, wenn er nicht lesbar ist. */
export function compileExpression(source: string): Fn {
  let src = source.trim();
  if (!src) throw new Error("Der Term ist leer.");
  if (src.length > MAX_EXPRESSION) throw new Error(`Der Term ist länger als ${MAX_EXPRESSION} Zeichen.`);
  // "f(x) = ..." oder "y = ..." davor ist erlaubt.
  src = src.replace(/^\s*(?:[a-zA-Z]\s*\(\s*x\s*\)|y)\s*=\s*/, "");
  const tokens = tokenize(src);
  let pos = 0;
  let depth = 0;
  const peek = () => tokens[pos];
  const isOp = (v: string) => peek()?.kind === "op" && peek()!.value === v;
  const startsAtom = () => {
    const t = peek();
    return t !== undefined && (t.kind === "num" || t.kind === "name" || (t.kind === "op" && t.value === "("));
  };

  const expr = (): Node => {
    if (++depth > 40) throw new Error("Der Term ist zu tief verschachtelt.");
    let left = term();
    while (isOp("+") || isOp("-")) {
      const op = tokens[pos++]!.value;
      const a = left;
      const b = term();
      left = op === "+" ? (x) => a(x) + b(x) : (x) => a(x) - b(x);
    }
    depth--;
    return left;
  };
  const term = (): Node => {
    let left = unary();
    for (;;) {
      if (isOp("*") || isOp("/")) {
        const op = tokens[pos++]!.value;
        const a = left;
        const b = unary();
        left = op === "*" ? (x) => a(x) * b(x) : (x) => a(x) / b(x);
      } else if (startsAtom()) {
        // Malpunkt weggelassen: "2x", "3(x+1)", "x sin(x)".
        const a = left;
        const b = power();
        left = (x) => a(x) * b(x);
      } else return left;
    }
  };
  const unary = (): Node => {
    if (isOp("-")) {
      pos++;
      const a = unary();
      return (x) => -a(x);
    }
    if (isOp("+")) {
      pos++;
      return unary();
    }
    return power();
  };
  const power = (): Node => {
    const base = atom();
    if (!isOp("^")) return base;
    pos++;
    const exp = unary(); // rechtsassoziativ: 2^3^2 = 2^(3^2), und -x^2 = -(x^2)
    return (x) => base(x) ** exp(x);
  };
  const atom = (): Node => {
    const t = tokens[pos++];
    if (!t) throw new Error("Der Term hört mittendrin auf.");
    if (t.kind === "num") {
      const v = t.value;
      return () => v;
    }
    if (t.kind === "op") {
      if (t.value !== "(") throw new Error(`Unerwartetes Zeichen "${t.value}".`);
      const inner = expr();
      if (!isOp(")")) throw new Error("Eine Klammer wird nicht geschlossen.");
      pos++;
      return inner;
    }
    if (t.value === "x") return (x) => x;
    if (Object.hasOwn(CONSTANTS, t.value)) {
      const v = CONSTANTS[t.value]!;
      return () => v;
    }
    const f = Object.hasOwn(FUNCTIONS, t.value) ? FUNCTIONS[t.value] : undefined;
    if (f) {
      if (!startsAtom()) throw new Error(`Nach "${t.value}" fehlt das Argument.`);
      // sin(x)^2 heißt (sin x)^2: das Argument ist nur das nächste Stück.
      const arg = atom();
      return (x) => f(arg(x));
    }
    throw new Error(`"${t.value}" ist nicht erlaubt. Erlaubt sind x, pi, e und ${Object.keys(FUNCTIONS).join(", ")}.`);
  };

  const root = expr();
  if (pos < tokens.length) throw new Error(`Unerwartetes "${tokens[pos]!.value}" am Ende.`);
  return (x) => {
    const v = root(x);
    return Number.isFinite(v) ? v : NaN;
  };
}

/** Prüft einen Term. null: in Ordnung, sonst die Fehlermeldung. */
export function expressionError(source: string): string | null {
  try {
    compileExpression(source);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}
