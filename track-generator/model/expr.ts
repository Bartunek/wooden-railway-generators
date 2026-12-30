/**
 * Evaluates the subset of SolidCraft expressions the generators use, so that one formula drives both the .sc file and
 * the numbers TypeScript needs (edge picks, functional zones). Lengths in mm, angles in radians.
 */
type Fn = (...args: number[]) => number;
const FUNCTIONS: Record<string, Fn> = {
  sqrt: Math.sqrt, abs: Math.abs, min: Math.min, max: Math.max, floor: Math.floor, ceil: Math.ceil,
  sin: Math.sin, cos: Math.cos, tan: Math.tan, acos: Math.acos, atan: Math.atan,
  if: (c, a, b) => (c !== 0 ? a! : b!),
  lt: (a, b) => Number(a! < b!), le: (a, b) => Number(a! <= b!), gt: (a, b) => Number(a! > b!), ge: (a, b) => Number(a! >= b!),
};
const UNITS: Record<string, number> = { mm: 1, deg: Math.PI / 180 };

export function evaluate(text: string, scope: ReadonlyMap<string, number>): number {
  const tokens = text.match(/\d+\.?\d*(?:e-?\d+)?|\.\d+|[A-Za-z_]\w*|[-+*/^(),]|\S/g) ?? [];
  let i = 0;
  const fail = (what: string): never => {
    throw new Error(`Bad expression "${text}": ${what}`);
  };
  const take = (token: string) => (tokens[i] === token ? (i++, true) : false);
  const need = (token: string) => take(token) || fail(`expected "${token}" but found "${tokens[i] ?? "the end"}"`);

  const sum = (): number => {
    let v = product();
    for (;;) {
      if (take("+")) v += product();
      else if (take("-")) v -= product();
      else return v;
    }
  };
  const product = (): number => {
    let v = signed();
    for (;;) {
      if (take("*")) v *= signed();
      else if (take("/")) v /= signed();
      else return v;
    }
  };
  const signed = (): number => (take("-") ? -signed() : power());
  const power = (): number => {
    const base = atom();
    return take("^") ? base ** signed() : base;
  };
  const atom = (): number => {
    const token = tokens[i++] ?? fail("it ends too early");
    if (token === "(") {
      const v = sum();
      need(")");
      return v;
    }
    if (/^[\d.]/.test(token)) {
      const unit = UNITS[tokens[i] ?? ""];
      if (unit !== undefined) i++;
      return Number(token) * (unit ?? 1);
    }
    if (token === "pi") return Math.PI;
    const fn = Object.hasOwn(FUNCTIONS, token) ? FUNCTIONS[token] : undefined;
    if (fn && take("(")) {
      const args = [sum()];
      while (take(",")) args.push(sum());
      need(")");
      return fn(...args);
    }
    return scope.get(token) ?? fail(`unknown name "${token}"`);
  };

  const value = sum();
  if (i < tokens.length) fail(`unexpected "${tokens[i]}"`);
  if (!Number.isFinite(value)) fail("it has no finite value");
  return value;
}
