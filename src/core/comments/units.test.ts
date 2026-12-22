import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { formatUnit, looksLikeUnit, parseUnit } from "./units.ts";

/** Factors as `symbol: power`. The order is checked by `formatUnit`. */
const factors = (text: string, extra?: string[]) => {
  const unit = parseUnit(text, extra);
  return unit && Object.fromEntries(unit.factors.map(({ symbol, power }) => [symbol, power]));
};

describe("parseUnit", () => {
  // The 25 units in the documentation comments of Fugacity, each worked out by hand.
  it.each([
    ["-", {}, "-"],
    ["1/K", { K: -1 }, "1/K"],
    ["1/K^2", { K: -2 }, "1/K²"],
    ["1/K^3", { K: -3 }, "1/K³"],
    ["1/K^4", { K: -4 }, "1/K⁴"],
    ["J m^3/(mol^2 K)", { J: 1, m: 3, mol: -2, K: -1 }, "J m³/(mol² K)"],
    ["J m^3/mol^2", { J: 1, m: 3, mol: -2 }, "J m³/mol²"],
    ["J/(mol K)", { J: 1, mol: -1, K: -1 }, "J/(mol K)"],
    ["J/(mol K^2)", { J: 1, mol: -1, K: -2 }, "J/(mol K²)"],
    ["J/m^3", { J: 1, m: -3 }, "J/m³"],
    ["J/mol", { J: 1, mol: -1 }, "J/mol"],
    ["K", { K: 1 }, "K"],
    ["K^2", { K: 2 }, "K²"],
    ["Pa", { Pa: 1 }, "Pa"],
    ["Pa m^3/(mol K)", { Pa: 1, m: 3, mol: -1, K: -1 }, "Pa m³/(mol K)"],
    ["Pa m^3/mol", { Pa: 1, m: 3, mol: -1 }, "Pa m³/mol"],
    ["Pa m^6/mol^2", { Pa: 1, m: 6, mol: -2 }, "Pa m⁶/mol²"],
    ["Pa/K", { Pa: 1, K: -1 }, "Pa/K"],
    ["Pa/K^2", { Pa: 1, K: -2 }, "Pa/K²"],
    ["kg/mol", { kg: 1, mol: -1 }, "kg/mol"],
    ["m^2/(s^2 K)", { m: 2, s: -2, K: -1 }, "m²/(s² K)"],
    ["m^2/s^2", { m: 2, s: -2 }, "m²/s²"],
    ["m^3/mol", { m: 3, mol: -1 }, "m³/mol"],
    ["m^5/(mol s^2)", { m: 5, mol: -1, s: -2 }, "m⁵/(mol s²)"],
    ["mol/m^3", { mol: 1, m: -3 }, "mol/m³"],
  ])("reads %s", (text, expected, formatted) => {
    expect(parseUnit(text)?.source).toBe(text);
    expect(factors(text)).toEqual(expected);
    expect(formatUnit(parseUnit(text) as NonNullable<ReturnType<typeof parseUnit>>)).toBe(formatted);
  });

  it.each([
    ["kPa", { kPa: 1 }],
    ["J mol^-1 K^-1", { J: 1, mol: -1, K: -1 }],
    ["J*mol^-1", { J: 1, mol: -1 }],
    ["J · mol⁻¹", { J: 1, mol: -1 }],
    ["m³/mol", { m: 3, mol: -1 }],
    ["s⁻¹²", { s: -12 }],
    ["J / ( mol K )", { J: 1, mol: -1, K: -1 }],
    ["J/(mol\n   K)", { J: 1, mol: -1, K: -1 }],
    ["1/(K)", { K: -1 }],
    ["Pa^0.5", { Pa: 0.5 }],
    ["J K^(1/2)/mol", { J: 1, K: 0.5, mol: -1 }],
    ["1/K^(-1/2)", { K: 0.5 }],
    ["µm", { µm: 1 }],
    ["°C", { "°C": 1 }],
    ["%", { "%": 1 }],
  ])("also reads %s", (text, expected) => {
    expect(factors(text)).toEqual(expected);
  });

  it.each([
    "", " ", "0", "1", "0, 1", "a, b", "i", "in", "out", "as", "at", "in,out", "x", "see below", "J/molK", "J/mol K", "J/mol/K",
    "J/", "/K", "J/()", "(J)", "(J)/K", "J/(mol K", "J//K", "K^", "K^0", "K^x", "K^i", "J/(m^3 K^i)", "K^-1/2", "K^(1/0)",
    "K2", "2 K", "J**K", "- K", "-/K", "1 K", "KK", "k", "Kelvin", "constructor", "J)/(K",
  ])("does not read %s", (text) => {
    expect(parseUnit(text)).toBeNull();
  });

  it("accepts the project's own symbols", () => {
    expect(parseUnit("USD/kg")).toBeNull();
    expect(factors("USD/kg", ["USD"])).toEqual({ USD: 1, kg: -1 });
    expect(factors("lb_m/ft^3", ["lb_m", "ft"])).toEqual({ lb_m: 1, ft: -3 });
  });

  it("reads back what formatUnit writes", async () => {
    const factor = fc.record({
      symbol: fc.constantFrom("J", "mol", "K", "kPa", "°C", "%", "m", "own_1"),
      power: fc.oneof(
        fc.integer({ min: -20, max: 20 }).filter((power) => power !== 0),
        fc.constantFrom(0.5, -0.5, 1 / 3, -2.25),
      ),
    });
    await fc.assert(
      fc.property(fc.array(factor, { maxLength: 6 }), (list) => {
        // Positive powers come first, as `formatUnit` writes them.
        const sorted = [...list.filter(({ power }) => power > 0), ...list.filter(({ power }) => power < 0)];
        const text = formatUnit({ source: "", factors: list });
        expect(parseUnit(text, ["own_1"])).toEqual({ source: text, factors: sorted });
      }),
    );
  });

  it("does not crash", async () => {
    const text = fc.array(fc.constantFrom("J", "mol", "^", "(", ")", "/", " ", "-", "1", "2", "²", "⁻", "*", ".", "€"));
    await fc.assert(
      fc.property(text, (parts) => {
        const unit = parseUnit(parts.join(""));
        if (unit) expect(parseUnit(formatUnit(unit))).not.toBeNull();
        looksLikeUnit(parts.join(""));
      }),
      { numRuns: 1000 },
    );
  });
});

describe("looksLikeUnit", () => {
  it.each(["J/molK", "J/mol K", "J/mol/K", "K^-1/2", "J/(m^3 K^i)", "j/mol", "K^", "m²/x", "%/x"])("%s", (text) => {
    expect(looksLikeUnit(text)).toBe(true);
  });

  it.each(["0, 1", "0", "i", "in,out", "see K", "a/b", "n^2", "K/mol, J", "x/y = K/s", "1/2", ""])("not %s", (text) => {
    expect(looksLikeUnit(text)).toBe(false);
  });

  it("knows the project's own symbols", () => {
    expect(looksLikeUnit("USD/x", ["USD"])).toBe(true);
  });
});
