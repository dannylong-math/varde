// A site with a sidebar that is too long to be in every page. `node scripts/build-menu.js` builds it for the tests.
import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";
import { cppDocs } from "varde/starlight";
import { MENU_SITE } from "../demo/sites.js";

/** `plain`, or `router`. */
const name = process.env["VARDE_MENU_SITE"] ?? "plain";

export default defineConfig({
  site: "https://varde.example",
  base: MENU_SITE.base,
  outDir: `./dist/${name}`,
  cacheDir: `./node_modules/.astro-${name}`,
  integrations: [
    starlight({
      title: "Shapes",
      // With Astro's router, which some sites add.
      ...(name === "router" && { components: { Head: "./src/Head.astro" } }),
      sidebar: [
        { label: "Guides", items: [{ label: "Start", link: "/" }] },
        { label: "Closed", collapsed: true, items: [{ label: "Start again", link: "/" }] },
      ],
      plugins: [cppDocs({ headers: ["include/*.hpp"], namespaces: ["shapes", "tools", "units"] })],
    }),
  ],
});
