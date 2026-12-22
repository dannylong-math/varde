import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";
import { parseOptions } from "../core/options.ts";
import type { VardeOptions } from "../core/options.ts";
import { contrastWarnings, resolveTheme, themeCss } from "../core/theme.ts";
import { resolveFonts } from "./fonts.ts";

/** The module that loads the theme. The API pages import it; other pages of a site without Starlight can too. */
export const THEME_MODULE = "virtual:varde/theme";

/**
 * The Astro integration, without Starlight. It checks the options, so that mistakes show up at startup, and
 * provides the theme. The API pages themselves come with a later task.
 */
export function varde(input: VardeOptions): AstroIntegration {
  const options = parseOptions(input);
  return {
    name: "varde",
    hooks: {
      "astro:config:setup": ({ config, logger, updateConfig, createCodegenDir }) => {
        logger.debug(`Reading ${options.headers.join(", ")} from ${fileURLToPath(config.root)}`);

        const theme = resolveTheme(options.theme);
        for (const warning of contrastWarnings(theme)) logger.warn(warning);
        const fonts = resolveFonts(theme.fonts, fileURLToPath(new URL("package.json", config.root)));
        // A real file, which people can also look at to see which variables there are.
        const folder = createCodegenDir();
        mkdirSync(folder, { recursive: true });
        const file = fileURLToPath(new URL("theme.css", folder));
        writeFileSync(file, themeCss(theme, fonts.families));
        // Not `injectScript("page-ssr")`: Astro 7.5.3 leaves that out of injected routes, which all of Starlight's are.
        // Astro keeps rendered Markdown until its configuration changes, and Expressive Code writes the name of its
        // style sheet, which depends on the colours, into it. Astro ignores this key, but notices the change.
        updateConfig({ varde: theme } as object);
        updateConfig({ vite: { plugins: [themePlugin([...fonts.styles, file])] } });
      },
    },
  };
}

/** The part of Vite's plugins that this one uses. Vite itself is not a dependency of varde. */
interface ThemePlugin {
  name: string;
  resolveId(id: string): string | undefined;
  load(id: string): string | undefined;
}

/** Makes a module that loads these style sheets. */
export function themePlugin(styles: string[]): ThemePlugin {
  const resolved = `\0${THEME_MODULE}`;
  return {
    name: "varde:theme",
    resolveId: (id) => (id === THEME_MODULE ? resolved : undefined),
    load: (id) =>
      id === resolved ? styles.map((path) => `import ${JSON.stringify(path.replaceAll("\\", "/"))};`).join("\n") : undefined,
  };
}
