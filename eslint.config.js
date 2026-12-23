import js from "@eslint/js";
import astro from "eslint-plugin-astro";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";
import boundaries from "./eslint/boundaries.js";

const tests = ["**/*.test.ts"];

/** Ways to reach files, the clock, the network, the environment or chance without importing anything. */
const IMPURE_GLOBALS = [
  "process", "global", "globalThis", "require", "module", "Buffer", "console", "fetch", "WebSocket", "EventSource",
  "XMLHttpRequest", "navigator", "localStorage", "sessionStorage", "Date", "Temporal", "performance", "crypto",
  "setTimeout", "setInterval", "setImmediate", "queueMicrotask", "Worker", "WebAssembly", "eval", "Function",
];

export default defineConfig(
  globalIgnores(["dist/", "coverage/", ".cache/", "**/.astro/", "test/site/tmp/", "playground/dist/", "playground/dist-demo/", "test/fugacity/dist/", "test/fugacity/node_modules/", "test/fugacity/src/", "test/menu/dist/", "test/menu/node_modules/", "test/menu/src/", "playwright-report/", "test-results/"]),
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  astro.configs.recommended,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname, extraFileExtensions: [".astro"] },
    },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      eqeqeq: "error",
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-confusing-void-expression": ["error", { ignoreArrowShorthand: true }],
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
    },
  },
  { files: ["**/*.astro", "**/*.js", "**/*.mjs"], extends: [tseslint.configs.disableTypeChecked] },
  // `expect.stringContaining` and the like are `any`.
  { files: tests, rules: { "@typescript-eslint/no-unsafe-assignment": "off" } },
  // `const { unwanted, ...rest } = object` is how to leave something out.
  { rules: { "@typescript-eslint/no-unused-vars": ["error", { ignoreRestSiblings: true }] } },
  { files: ["scripts/**", "eslint/**", "playground/*.mjs", "test/**/*.js", "test/**/*.mjs", "claude-plugin/**/*.mjs"], languageOptions: { globals: { console: false, process: false, performance: false, URL: false } } },

  // Boundaries. Tests may use what they need.
  {
    files: ["src/**/*.{ts,astro}"],
    ignores: tests,
    plugins: { varde: { rules: { boundaries } } },
    rules: {
      "varde/boundaries": "error",
      "no-restricted-globals": ["error", { name: "Bun", message: "The product must run on Node." }],
    },
  },
  {
    files: ["src/core/**"],
    ignores: tests,
    rules: {
      "no-restricted-globals": [
        "error",
        ...["Bun", ...IMPURE_GLOBALS].map((name) => ({ name, message: "src/core must stay pure." })),
      ],
      "no-restricted-properties": ["error", { object: "Math", property: "random", message: "src/core must stay pure." }],
      "no-restricted-syntax": [
        "error",
        { selector: "MetaProperty[meta.name='import']", message: "src/core must stay pure." },
      ],
    },
  },
);
