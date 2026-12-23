import { getViteConfig } from "astro/config";
import { configDefaults, defineConfig } from "vitest/config";
import { THEME_MODULE, virtualModules } from "./src/astro/index.ts";

// Tests that render components to HTML, which only Astro's Vite plugins can read.
const components = ["src/**/*.component.test.ts"];
// The same, but of real headers, so that they also need libclang and Fugacity.
const site = ["src/**/*.site.test.ts"];
const real = ["src/**/*.real.test.ts", "test/**/*.real.test.ts"];

export default defineConfig({
  test: {
    // A mistake in a libclang call can crash the process; this way it takes down only one test file.
    pool: "forks",
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["src/**/*.test.ts", "test/**/*.test.ts"],
          exclude: [...configDefaults.exclude, ...real, ...components, ...site, "test/browser/**"],
        },
      },
      ...[{ name: "components", include: components }, { name: "site", include: site, testTimeout: 60_000, hookTimeout: 60_000 }].map((test) =>
        getViteConfig({ test: { ...test, pool: "forks" }, plugins: [virtualModules({ [THEME_MODULE]: "" })] }, { configFile: false, logLevel: "error" })),
      // Tests that need libclang, Doxygen or Fugacity.
      { extends: true, test: { name: "real", include: real, testTimeout: 60_000, hookTimeout: 60_000 } },
    ],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      reporter: ["text", "html", "lcov"],
      thresholds: {
        "src/core/**": { lines: 100, branches: 100, functions: 100, statements: 100 },
        "src/clang/**": { lines: 100, branches: 100, functions: 100, statements: 100 },
      },
    },
  },
});
