import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";
import { cppDocs } from "varde/starlight";
import varde from "./varde.config.mjs";

export default defineConfig({
  site: "https://varde.example",
  integrations: [
    starlight({
      title: "Orchard",
      plugins: [cppDocs(varde)],
    }),
  ],
});
