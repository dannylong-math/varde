import { fileURLToPath } from "node:url";
import type { StarlightPlugin } from "@astrojs/starlight/types";
import { THEME_MODULE, varde } from "../astro/index.ts";
import { parseOptions } from "../core/options.ts";
import type { VardeOptions } from "../core/options.ts";
import { resolveTheme } from "../core/theme.ts";
import { codeThemes } from "./code-theme.ts";

/** The Starlight plugin: adds the `varde` integration to the site, and gives Starlight the same theme. */
export function cppDocs(options: VardeOptions): StarlightPlugin {
  // Outside the hook, so that mistakes in the options are reported even before Starlight starts.
  const integration = varde(options);
  const theme = resolveTheme(parseOptions(options).theme);
  return {
    name: "varde",
    hooks: {
      "config:setup": ({ config, addIntegration, updateConfig }) => {
        addIntegration(integration);
        // First, so that the site's own style sheets win.
        const adapter = fileURLToPath(new URL("./starlight.css", import.meta.url));
        updateConfig({ customCss: [THEME_MODULE, adapter, ...(config.customCss ?? [])] });

        // Someone who has chosen other colours for code, or has turned Expressive Code off, keeps that.
        const code = config.expressiveCode ?? {};
        const themes = codeThemes(theme);
        if (themes && typeof code === "object" && !code.themes) {
          updateConfig({ expressiveCode: { useStarlightUiThemeColors: true, ...code, themes } });
        }
      },
    },
  };
}
