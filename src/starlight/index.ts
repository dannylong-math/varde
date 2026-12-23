import { fileURLToPath } from "node:url";
import type { StarlightPlugin } from "@astrojs/starlight/types";
import { THEME_MODULE, varde } from "../astro/index.ts";
import { parseOptions } from "../core/options.ts";
import type { VardeOptions } from "../core/options.ts";
import { resolveTheme } from "../core/theme.ts";
import { MENUS } from "../astro/urls.ts";
import { codeThemes } from "./code-theme.ts";

export { cppLinks } from "../astro/index.ts";

/** The Starlight plugin: adds the `varde` integration to the site, and gives Starlight the same theme. */
export function cppDocs(options: VardeOptions): StarlightPlugin {
  // Outside the hook, so that mistakes in the options are reported even before Starlight starts.
  const { route, theme: chosen } = parseOptions(options);
  const theme = resolveTheme(chosen);
  return {
    name: "varde",
    hooks: {
      "config:setup": ({ config, addIntegration, addRouteMiddleware, updateConfig }) => {
        const { root: _root, ...locales } = config.locales ?? {};
        const guides = {
          collection: "docs", locales: Object.keys(locales),
          ...(config.defaultLocale !== undefined && config.defaultLocale !== "root" && { defaultLocale: config.defaultLocale }),
        };
        // Compiled, the other files are JavaScript, like this one.
        const extension = import.meta.url.endsWith(".ts") ? "ts" : "js";
        // When varde is a link to another folder, that can have a Starlight of its own. Two copies of its styles are in
        // the wrong order.
        addIntegration({
          name: "varde/starlight",
          hooks: {
            "astro:config:setup": ({ injectRoute, updateConfig }) => {
              updateConfig({ vite: { resolve: { dedupe: ["@astrojs/starlight"] } } });
              injectRoute({ pattern: `${route}/${MENUS}/[name].json`, entrypoint: fileURLToPath(new URL(`./menu-file.${extension}`, import.meta.url)) });
            },
          },
        });
        addIntegration(varde(options, { layout: fileURLToPath(new URL("./Layout.astro", import.meta.url)), guides }));
        addRouteMiddleware({ entrypoint: fileURLToPath(new URL(`./route-data.${extension}`, import.meta.url)) });
        // First, so that the site's own style sheets win.
        const adapter = fileURLToPath(new URL("./starlight.css", import.meta.url));
        updateConfig({ customCss: [THEME_MODULE, adapter, ...(config.customCss ?? [])] });

        // As Starlight decides it. With `prerender: false`, it accepts no other settings.
        const { pagefind = config.prerender ?? true } = config;
        // Otherwise all operators are the same word. Not with brackets: in `f(Tree)`, `Tree` has to be a word.
        if (pagefind !== false) {
          const search = typeof pagefind === "object" ? pagefind : {};
          updateConfig({ pagefind: { ...search, index: { includeCharacters: "+-*/%=!<>|^~", ...search.index } } });
        }

        // Long C++ names need places to break, and long sidebars a file of their own. A site with such components of
        // its own keeps them.
        const own = Object.fromEntries(["PageTitle", "Sidebar"].map((name) => [name, fileURLToPath(new URL(`./${name}.astro`, import.meta.url))]));
        updateConfig({ components: { ...own, ...config.components } });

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
