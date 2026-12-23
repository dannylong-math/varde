import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../..", import.meta.url));

describe("Sätteri", () => {
  it("is the copy that Astro renders the guides with", () => {
    const own = createRequire(import.meta.url);
    // Starlight brings an older one, so go through the packages that Astro itself asks for.
    const astro = createRequire(own.resolve("astro/package.json"));
    const processor = createRequire(astro.resolve("@astrojs/markdown-satteri"));
    expect(own.resolve("satteri")).toBe(processor.resolve("satteri"));
  });

  it("is not loaded by config files, which import only src/index.ts", () => {
    // Its native code would then have to work for every command. Here it can't be found.
    const load = (path: string) =>
      execFileSync(process.execPath, ["--input-type=module", "--eval", `await import("${path}")`], {
        cwd: root,
        env: { ...process.env, NAPI_RS_NATIVE_LIBRARY_PATH: "/missing" },
        stdio: "pipe",
      });
    expect(() => load("./src/core/comments/markdown.ts")).toThrow("native binding");
    expect(() => load("./src/index.ts")).not.toThrow();
  });
});
