import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { AstroConfig, AstroIntegration } from "astro";
import { parseOptions } from "../core/options.ts";
import type { VardeOptions } from "../core/options.ts";
import { contrastWarnings, resolveTheme, themeCss } from "../core/theme.ts";
import { resolveFonts } from "./fonts.ts";
import { Live, REFRESH } from "./live.ts";
import { createReader } from "./reader.ts";
import { currentRun, isCI, Problems, startRun } from "./run.ts";
import type { Run } from "./run.ts";
import type { Ending } from "./urls.ts";

/** The module that loads the theme. The API pages import it; other pages of a site without Starlight can too. */
export const THEME_MODULE = "virtual:varde/theme";

/** The pages' settings, and the layout that they are in. */
export const CONFIG_MODULE = "virtual:varde/config";
export const LAYOUT_MODULE = "virtual:varde/layout";

export interface SiteSettings {
  /**
   * The component that the API pages are in, as a path from the project root. It gets the properties of
   * `LayoutProps` and shows its default slot. Default: a plain page. With Starlight, always Starlight's.
   */
  layout?: string;
}

/**
 * The Astro integration, for sites without Starlight. It adds the API pages below `route`, and checks them after a
 * build. The site has to define the content collection itself: see `cppLoader`.
 */
export function varde(input: VardeOptions, { layout }: SiteSettings = {}): AstroIntegration {
  const options = parseOptions(input);
  const problems = new Problems();
  return {
    name: "varde",
    hooks: {
      "astro:config:setup": ({ config, command, updateConfig, createCodegenDir, injectRoute, injectScript, logger }) => {
        const theme = resolveTheme(options.theme);
        const fonts = resolveFonts(theme.fonts, fileURLToPath(new URL("package.json", config.root)));
        // A real file, which people can also look at to see which variables there are.
        const folder = createCodegenDir();
        mkdirSync(folder, { recursive: true });
        const file = fileURLToPath(new URL("theme.css", folder));
        writeFileSync(file, themeCss(theme, fonts.families));

        const run: Run = {
          options,
          root: fileURLToPath(config.root),
          command,
          problems,
          settings: { base: config.base, route: options.route, ending: endingOf(config) },
          loaded: null,
          listeners: new Set(),
          live: null,
          load: async (context) => (await import("./loader.ts")).loadPages(context, run),
        };
        const previous = currentRun();
        previous?.live?.close();
        if (command === "dev") {
          run.live = new Live(run, createReader(), logger);
          // Astro restarts for changes that need not be about the headers. They may have errors just then.
          if (previous?.root === run.root && JSON.stringify(previous.options) === JSON.stringify(options)) run.loaded = previous.loaded;
          injectScript("page", `import ${importable(fileURLToPath(new URL(`./notice.${import.meta.url.endsWith(".ts") ? "ts" : "js"}`, import.meta.url)))};`);
        }
        startRun(run);
        problems.set("setup", contrastWarnings(theme).map((message) => (
          { rule: "low-contrast", severity: "warning", message, suggestion: null, file: null, line: 0, column: 0 }
        )));

        const settings = { ...run.settings, macros: options.math.macros };
        const modules = {
          // Not `injectScript("page-ssr")`: Astro 7.5.3 leaves that out of injected routes, which all of Starlight's are.
          [THEME_MODULE]: loadStyles([...fonts.styles, file]),
          [CONFIG_MODULE]: Object.entries(settings).map(([name, value]) => `export const ${name} = ${JSON.stringify(value)};`).join("\n"),
          [LAYOUT_MODULE]: `export { default } from ${importable(
            layout === undefined ? fileURLToPath(new URL("./Layout.astro", import.meta.url)) : resolve(fileURLToPath(config.root), layout),
          )};`,
        };
        // Astro keeps rendered Markdown until its configuration changes, and Expressive Code writes the name of its
        // style sheet, which depends on the colours, into it. Astro ignores this key, but notices the change.
        updateConfig({ varde: theme } as object);
        updateConfig({ vite: { plugins: [virtualModules(modules)] } });
        injectRoute({ pattern: `${options.route}/[...path]`, entrypoint: new URL("./Route.astro", import.meta.url) });
      },
      "astro:server:setup": ({ server, refreshContent }) => {
        // Vite calls this for each server that it makes when it restarts.
        currentRun()?.live?.attach(server, async () => refreshContent?.(REFRESH));
      },
      "astro:server:done": () => currentRun()?.live?.close(),
      "astro:build:done": async ({ dir, logger }) => {
        const run = currentRun();
        if (!run?.loaded) throw new Error('The C++ pages have no content. Add `cpp: defineCollection({ loader: cppLoader() })` to src/content.config.ts, with cppLoader from "varde/loader"');
        // Loaded only now: a development server has no use for it.
        const { checkBuild, finishBuild } = await import("./report.ts");
        const started = performance.now();
        run.problems.set("check", checkBuild(fileURLToPath(dir), run.loaded, run.settings));
        logger.info(`Checked the pages in ${((performance.now() - started) / 1000).toFixed(1)} s`);
        finishBuild(run, isCI(process.env), logger);
      },
    },
  };
}

/**
 * What Astro makes addresses end with. `ignore` is its default, where the folders of a build have a slash. With
 * `preserve`, only pages whose source is called `index` get a folder, and those of varde are made by one route.
 */
function endingOf({ build, trailingSlash }: Pick<AstroConfig, "build" | "trailingSlash">): Ending {
  if (build.format !== "directory") return ".html";
  return trailingSlash === "never" ? "" : "/";
}

/** The part of Vite's plugins that this one uses. Vite itself is not a dependency of varde. */
interface ModulePlugin {
  name: string;
  resolveId(id: string): string | undefined;
  load(id: string): string | undefined;
}

const importable = (path: string): string => JSON.stringify(path.replaceAll("\\", "/"));

/** Code of a module that loads these style sheets. */
export const loadStyles = (styles: string[]): string => styles.map((path) => `import ${importable(path)};`).join("\n");

/** Modules without a file: code by name. */
export function virtualModules(modules: Record<string, string>): ModulePlugin {
  return {
    name: "varde:modules",
    resolveId: (id) => (Object.hasOwn(modules, id) ? `\0${id}` : undefined),
    load: (id) => (id.startsWith("\0") ? modules[id.slice(1)] : undefined),
  };
}
