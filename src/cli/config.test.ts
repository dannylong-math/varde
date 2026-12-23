import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { ConfigError, loadConfig } from "./config.ts";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "varde-config-"));
});
afterEach(() => rmSync(root, { recursive: true }));

it("loads varde.config.mjs and fills in the defaults", async () => {
  const path = join(root, "varde.config.mjs");
  writeFileSync(path, 'export default { headers: ["a.hpp"], namespaces: ["a"] };');
  expect(await loadConfig(root)).toMatchObject({ path, root, options: { headers: ["a.hpp"], strict: "ci" } });
});

it("loads another file, and takes its folder as the root", async () => {
  writeFileSync(join(root, "other.mjs"), 'export default { headers: ["a.hpp"], namespaces: ["a"] };');
  expect(await loadConfig(tmpdir(), join(root, "other.mjs"))).toMatchObject({ root });
});

it.each([
  [null, "does not exist"],
  ["export default {", "does not run"],
  ['throw new Error("own mistake")', "own mistake"],
  ["export const config = {};", "no default export"],
  ['export default { header: ["a.hpp"], namespaces: ["a"] };', "Did you mean `headers`?"],
])("explains what is wrong with %j", async (text, message) => {
  if (text !== null) writeFileSync(join(root, "varde.config.mjs"), text);
  const loading = loadConfig(root);
  await expect(loading).rejects.toThrow(ConfigError);
  await expect(loading).rejects.toThrow(message);
});
