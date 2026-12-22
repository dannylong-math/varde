import { expect, it } from "vitest";
import { splitName } from "./outline.ts";

it.each([
  ["a::b_c", ["a::", "b_", "c"]],
  ["PengRobinson<double,HTTPServer2D>", ["Peng", "Robinson", "<", "double,", "HTTP", "Server2", "D>"]],
  ["operator<<", ["operator", "<", "<"]],
  ["x", ["x"]],
])("breaks %s only between words", (name, parts) => {
  expect(splitName(name)).toEqual(parts);
});
