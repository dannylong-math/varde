import { fileURLToPath } from "node:url";
import type { StarlightPlugin } from "@astrojs/starlight/types";
import { THEME_MODULE, varde } from "../astro/index.ts";
import { parseOptions } from "../core/options.ts";
import type { VardeOptions } from "../core/options.ts";
import { resolveTheme } from "../core/theme.ts";
import { codeThemes } from "./code-theme.ts";

export { cppLinks } from "../astro/index.ts";

/** The Starlight plugin: adds the `varde` integration to the site, and gives Starlight the same theme. */
export function cppDocs(options: VardeOptions): StarlightPlugin {
  // Outside the hook, so that mistakes in the options are reported even before Starlight starts.
  const theme = resolveTheme(parseOptions(options).theme);
  return {
    name: "varde",
    hooks: {
      "config:setup": ({ config, addIntegration, addRouteMiddleware, updateConfig }) => {
        const { root: _root, ...locales } = config.locales ?? {};
        const guides = {
          collection: "docs", locales: Object.keys(locales),
          ...(config.defaultLocale !== undefined && config.defaultLocale !== "root" && { defaultLocale: config.defaultLocale }),
        };
        // As Starlight decides it. With `prerender: false`, it accepts no other settings.
        const { pagefind = config.prerender ?? true } = config;
        const hasSearch = pagefind !== false;
        // When varde is a link to another folder, that can have a Starlight of its own. Two copies of its styles are in
        // the wrong order.
        addIntegration({
          name: "varde/starlight",
          hooks: { "astro:config:setup": ({ updateConfig }) => void updateConfig({ vite: { resolve: { dedupe: ["@astrojs/starlight"] } } }) },
        });
        addIntegration(varde(options, { layout: fileURLToPath(new URL("./Layout.astro", import.meta.url)), guides, search: hasSearch }));
        // Compiled, it is JavaScript, like this file.
        const extension = import.meta.url.endsWith(".ts") ? "ts" : "js";
        addRouteMiddleware({ entrypoint: fileURLToPath(new URL(`./route-data.${extension}`, import.meta.url)) });
        // First, so that the site's own style sheets win.
        const adapter = fileURLToPath(new URL("./starlight.css", import.meta.url));
        updateConfig({ customCss: [THEME_MODULE, adapter, ...(config.customCss ?? [])] });

        // Otherwise all operators are the same word. Not with brackets: in `f(Tree)`, `Tree` has to be a word.
        if (hasSearch) {
          const search = typeof pagefind === "object" ? pagefind : {};
          updateConfig({ pagefind: { ...search, index: { includeCharacters: "+-*/%=!<>|^~", ...search.index } } });
        }

        // Long C++ names need places to break. A site with a title component of its own keeps that.
        if (!config.components?.PageTitle) {
          const PageTitle = fileURLToPath(new URL("./PageTitle.astro", import.meta.url));
          updateConfig({ components: { ...config.components, PageTitle } });
        }

        // Someone who has chosen other colours for code, or has turned Expressive Code off, keeps that.
        const code = config.expressiveCode === true ? {} : (config.expressiveCode ?? {});
        const themes = codeThemes(theme);
        if (themes && code !== false && !code.themes) {
          updateConfig({ expressiveCode: { useStarlightUiThemeColors: true, ...code, themes } });
        }
      },
    },
  };
}
