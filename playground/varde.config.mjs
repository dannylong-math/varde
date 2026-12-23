import { defineConfig } from "varde";

// Shared by `astro.config.mjs` and the `varde` command.
export default defineConfig({
  headers: ["include/**/*.hpp"],
  namespaces: ["orchard"],
  compile: { includes: ["include"] },
  repo: "https://github.com/dannylong-math/varde",
});
