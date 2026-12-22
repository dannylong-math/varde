// Fugacity in strict mode, built from `src`.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("stops because of exactly the two mistakes in Fugacity's comments", () => {
  const root = fileURLToPath(new URL("../..", import.meta.url));
  const { VITEST: _vitest, NODE_ENV: _env, ...env } = process.env;
  const { status, stdout, stderr } = spawnSync("node", ["--conditions=varde-source", "node_modules/astro/bin/astro.mjs", "build", "--root", "test/fugacity"], {
    cwd: root, encoding: "utf8", env: { ...env, NO_COLOR: "1", FORCE_COLOR: "0", VARDE_SITE_STRICT: "1" },
  });
  expect(status).not.toBe(0);
  const places = [...(stderr + stdout).matchAll(/include\/(fugacity\/\S+\.hpp):(\d+): .* \((\S+)\)$/gm)].map(([, file, line, rule]) => `${rule ?? ""} ${file ?? ""}:${line ?? ""}`);
  expect(places, stderr + stdout).toEqual(["param-missing fugacity/core/eos_pair.hpp:57", "param-missing fugacity/core/eos_pair.hpp:60"]);
  expect(stderr + stdout).toContain("varde found 2 problems:");
});
