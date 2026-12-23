import { expect, it } from "vitest";
import { MODEL_VERSION } from "./model.ts";

it("has the version that readers of a stored model expect", () => {
  expect(MODEL_VERSION).toBe(1);
});
