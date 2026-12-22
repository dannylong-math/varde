import { expect, it } from "vitest";
import { formatUnit } from "./unit.ts";

it.each([
  ["-", {}, null],
  ["K", { K: 1 }, "K"],
  ["mol/m^3", { mol: 1, m: -3 }, "mol/m³"],
  ["J/(mol K)", { J: 1, mol: -1, K: -1 }, "J/(mol K)"],
  ["Pa m^3/mol", { Pa: 1, m: 3, mol: -1 }, "Pa m³/mol"],
  ["1/K^12", { K: -12 }, "1/K¹²"],
  ["Pa^0.5", { Pa: 0.5 }, "Pa^0.5"],
])("writes %s", (source, factors, expected) => {
  const list = Object.entries(factors).map(([symbol, power]) => ({ symbol, power }));
  expect(formatUnit({ source, factors: list })).toBe(expected);
});
