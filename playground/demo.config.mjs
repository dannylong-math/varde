// DEVELOPMENT ONLY: a site with the invented and hand-written models of `test/model`, for looking at the design and
// for the browser tests. `bun run demo` starts it. The real playground is `astro.config.mjs`.
//
// VARDE_DEMO_PRESET chooses the preset, VARDE_DEMO_BASE the folder that the site is served from.
import { fileURLToPath } from "node:url";
import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";
import { cppDocs } from "varde/starlight";
import varde from "./varde.config.mjs";

const preset = /** @type {"article" | "neutral" | "slate"} */ (process.env["VARDE_DEMO_PRESET"] ?? "article");
const page = (/** @type {string} */ name) => fileURLToPath(new URL(`../test/demo/${name}`, import.meta.url));

export default defineConfig({
  site: "https://varde.example",
  base: process.env["VARDE_DEMO_BASE"] ?? "/",
  outDir: `./dist-demo/${preset}`,
  cacheDir: `./node_modules/.astro-demo-${preset}`,
  integrations: [
    starlight({
      title: "Fugacity (demo)",
      sidebar: [
        { label: "Guide", items: [{ label: "Orchard", slug: "index" }, { label: "Writing on a page", link: "/dev/guide/" }] },
        {
          label: "API",
          items: [
            { label: "Core API", link: "/api/core/" },
            { label: "EquationOfState", link: "/api/fugacity/EquationOfState/" },
            { label: "Pressure", link: "/api/fugacity/pressure/" },
            { label: "Residual models", link: "/api/residual-models/" },
            { label: "PengRobinson", link: "/api/fugacity/PengRobinson/" },
            { label: "Everything (invented)", link: "/api/specimen/everything/" },
            { label: "blend (invented)", link: "/api/specimen/blend/" },
          ],
        },
      ],
      plugins: [cppDocs({ ...varde, theme: { preset } })],
    }),
    {
      name: "varde-demo",
      hooks: {
        "astro:config:setup": ({ injectRoute }) => {
          injectRoute({ pattern: "/api/[...path]", entrypoint: page("api.astro") });
          injectRoute({ pattern: "/dev/plain/[...path]", entrypoint: page("plain.astro") });
          injectRoute({ pattern: "/dev/guide", entrypoint: page("guide.astro") });
        },
      },
    },
  ],
});
