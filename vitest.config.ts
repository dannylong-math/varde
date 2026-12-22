import { configDefaults, defineConfig } from "vitest/config";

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
          exclude: [...configDefaults.exclude, ...real, "test/browser/**"],
        },
      },
      // Tests that need libclang, Doxygen or Fugacity.
      { extends: true, test: { name: "real", include: real, testTimeout: 60_000, hookTimeout: 60_000 } },
    ],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      reporter: ["text", "html"],
      thresholds: {
        "src/core/**": { lines: 100, branches: 100, functions: 100, statements: 100 },
        "src/clang/**": { lines: 100, branches: 100, functions: 100, statements: 100 },
      },
    },
  },
});
