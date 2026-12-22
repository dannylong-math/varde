import type { Unit } from "../core/model.ts";

const SUPERSCRIPTS = "⁰¹²³⁴⁵⁶⁷⁸⁹";

/** A power without its sign: `³`, or `^0.5` because there is no raised decimal point. */
function power(size: number): string {
  if (size === 1) return "";
  if (!Number.isInteger(size)) return `^${size}`;
  return String(size).replace(/\d/g, (digit) => SUPERSCRIPTS.charAt(Number(digit)));
}

/** A unit for reading, such as `J/(mol K²)`; null for "dimensionless". */
export function formatUnit({ factors }: Unit): string | null {
  if (factors.length === 0) return null;
  const write = (sign: 1 | -1) =>
    factors.filter((factor) => factor.power * sign > 0).map((factor) => factor.symbol + power(factor.power * sign));
  const [above, below] = [write(1), write(-1)];
  if (below.length === 0) return above.join(" ");
  const denominator = below.length === 1 ? below.join("") : `(${below.join(" ")})`;
  return `${above.length === 0 ? "1" : above.join(" ")}/${denominator}`;
}
