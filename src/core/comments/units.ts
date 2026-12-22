/**
 * Units such as `[J/(mol K)]` at the end of a description: SPEC.md section 7.3.
 *
 * ```text
 * unit    = "-" | product | numerator "/" denominator
 * product = factor { separator factor }          separator = spaces, "*" or "·"
 * numerator   = "1" | product
 * denominator = factor | "(" product ")"
 * factor  = symbol [ power ]
 * power   = "^" ["-"] number | "^(" ["-"] integer "/" integer ")" | superscript digits
 * ```
 */
import type { Unit } from "../model.ts";

/** Symbols that take a prefix, as in `kPa`. */
const PREFIXABLE = [
  "m", "g", "s", "A", "K", "mol", "cd", "rad", "sr", "Hz", "N", "Pa", "J", "W", "C", "V", "F", "Ω", "S", "Wb", "T", "H",
  "lm", "lx", "Bq", "Gy", "Sv", "kat", "L", "l", "bar", "eV", "cal",
];
/** Without the rarest ones, because `as` and `at` are English words too. */
const PREFIXES = ["", "P", "T", "G", "M", "k", "h", "da", "d", "c", "m", "µ", "μ", "u", "n", "p", "f"];
const OTHER = ["ohm", "min", "h", "d", "°", "°C", "degC", "deg", "atm", "Torr", "mmHg", "Da", "u", "t", "%", "rpm"];

const SYMBOLS = new Set([...PREFIXES.flatMap((prefix) => PREFIXABLE.map((symbol) => prefix + symbol)), ...OTHER]);

const SUPERSCRIPTS = "⁰¹²³⁴⁵⁶⁷⁸⁹";

/** A symbol, then its power. The symbol starts with a letter, `°` or `%`. */
const FACTOR = new RegExp(
  String.raw`^(?<symbol>[^\s\d^*·/()⁻${SUPERSCRIPTS}][^\s^*·/()⁻${SUPERSCRIPTS}]*)` +
    String.raw`(?:\^(?<decimal>-?\d+(?:\.\d+)?)|\^\((?<over>-?\d+)\/(?<under>[1-9]\d*)\)|(?<raised>⁻?[${SUPERSCRIPTS}]+))?$`,
  "u",
);

function parseFactor(source: string, extraSymbols: readonly string[]): Unit["factors"][number] | null {
  const groups = FACTOR.exec(source)?.groups as Record<string, string | undefined> | undefined;
  const symbol = groups?.["symbol"];
  if (!groups || symbol === undefined || !(SYMBOLS.has(symbol) || extraSymbols.includes(symbol))) return null;
  const { decimal, over, under, raised } = groups;
  let power = 1;
  if (decimal !== undefined) power = Number(decimal);
  else if (over !== undefined) power = Number(over) / Number(under);
  else if (raised !== undefined) {
    power = Number(raised.replace("⁻", "-").replace(/[^-]/g, (digit) => String(SUPERSCRIPTS.indexOf(digit))));
  }
  return power === 0 ? null : { symbol, power };
}

function parseProduct(source: string, extraSymbols: readonly string[]): Unit["factors"] | null {
  const factors = source.trim().split(/\s*[*·]\s*|\s+/).map((factor) => parseFactor(factor, extraSymbols));
  return factors.every((factor) => factor !== null) ? factors : null;
}

/** Reads the text between the brackets. Null when it is not a unit. */
export function parseUnit(text: string, extraSymbols: readonly string[] = []): Unit | null {
  const source = text.trim().replace(/\s+/g, " ");
  if (source === "-") return { source, factors: [] };
  // The slash of the division, not the one in `K^(1/2)`.
  const [above = "", below, ...more] = source.split(/(?<!\^\(-?\d+)\//);
  if (more.length > 0) return null;
  const numerator = below !== undefined && above.trim() === "1" ? [] : parseProduct(above, extraSymbols);
  if (below === undefined || numerator === null) return numerator && { source, factors: numerator };
  const inner = /^\s*\((.*)\)\s*$/.exec(below)?.[1];
  const denominator = parseProduct(inner ?? below, extraSymbols);
  // `J/mol K` could mean two things.
  if (denominator === null || (inner === undefined && denominator.length > 1)) return null;
  return { source, factors: [...numerator, ...denominator.map(({ symbol, power }) => ({ symbol, power: -power }))] };
}

/** Whether a bracket that is not a unit was probably meant to be one, such as `J/molK`. */
export function looksLikeUnit(text: string, extraSymbols: readonly string[] = []): boolean {
  if (!/[/^⁻⁰¹²³⁴-⁹]/.test(text) || /[^\p{L}\p{N}\s^*·/().%°⁻⁰¹²³⁴-⁹-]/u.test(text)) return false;
  return text.split(/[^\p{L}%°]+/u).some((word) => SYMBOLS.has(word) || extraSymbols.includes(word));
}

/** How to write a unit, such as `J/(mol K²)`. */
export function formatUnit({ factors }: Unit): string {
  const write = (list: Unit["factors"]) =>
    list
      .map(({ symbol, power }) => {
        const size = Math.abs(power);
        if (size === 1) return symbol;
        return symbol + (Number.isSafeInteger(size) ? raise(size) : `^${size}`);
      })
      .join(" ");
  const above = factors.filter(({ power }) => power > 0);
  const below = factors.filter(({ power }) => power < 0);
  if (factors.length === 0) return "-";
  if (below.length === 0) return write(above);
  const denominator = below.length > 1 ? `(${write(below)})` : write(below);
  return `${above.length > 0 ? write(above) : "1"}/${denominator}`;
}

const raise = (power: number): string => String(power).replace(/\d/g, (digit) => SUPERSCRIPTS.charAt(Number(digit)));
