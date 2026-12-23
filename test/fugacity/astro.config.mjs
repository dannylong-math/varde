// Fugacity's documentation with the options of SPEC.md section 5, for the tests. `bun run fugacity:build` builds it.
//
// VARDE_SITE chooses one of `sites.js`, and VARDE_SITE_HEADERS a folder with other headers than the pinned ones.
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";
import { cppDocs } from "varde/starlight";
import { FUGACITY_SITES } from "./sites.js";

const name = process.env["VARDE_SITE"] ?? "article";
const site = FUGACITY_SITES.find((one) => one.name === name);
if (!site) throw new Error(`There is no site ${name}`);
const here = fileURLToPath(new URL(".", import.meta.url));
const headers = relative(here, process.env["VARDE_SITE_HEADERS"] ?? fileURLToPath(new URL("../../.cache/fugacity", import.meta.url)));

export default defineConfig({
  site: "https://varde.example",
  base: site.base,
  outDir: `./dist/${name}`,
  cacheDir: `./node_modules/.astro-${name}`,
  integrations: [
    starlight({
      title: "Fugacity",
      sidebar: [
        { label: "Getting started", items: ["guides/introduction", "guides/getting-started", "guides/tutorial"] },
        { label: "Extending Fugacity", items: ["guides/implementing-a-new-eos", "guides/concepts"] },
      ],
      plugins: [
        cppDocs({
          headers: [`${headers}/include/**/*.hpp`],
          docs: [`${headers}/docs/api-groups.dox`],
          namespaces: ["fugacity"],
          examples: ["examples"],
          compile: { std: "c++23", includes: [`${headers}/include`], defines: ["FUGACITY_DOCUMENTATION"] },
          repo: "https://github.com/dannylong-math/fugacity",
          include: { undocumented: false, private: false },
          theme: { preset: site.preset },
          // Two comments of Fugacity lack `@return`. `test/site` checks that a strict build stops for them.
          strict: "never",
        }),
      ],
    }),
  ],
});
