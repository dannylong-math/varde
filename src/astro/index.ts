import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { AstroConfig, AstroIntegration } from "astro";
import { parseOptions } from "../core/options.ts";
import type { VardeOptions } from "../core/options.ts";
import { contrastWarnings, resolveTheme, themeCss } from "../core/theme.ts";
import { examplePaths } from "../load/examples.ts";
import { PICTURE_TYPES } from "../load/pictures.ts";
import { findPackage, resolveFonts } from "./fonts.ts";
import type { GuideSettings } from "./guides/backlinks.ts";
import { FORMAT } from "./guides/marks.ts";
import { cppLinks, PLUGIN } from "./guides/plugin.ts";
import { Live, REFRESH } from "./live.ts";
import { createReader } from "./reader.ts";
import { currentRun, isCI, Problems, startRun } from "./run.ts";
import type { Run } from "./run.ts";
import { IMAGES } from "./urls.ts";
import type { Ending } from "./urls.ts";

export { cppLinks };
export type { GuideSettings };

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
  /** Where the hand-written pages are, so that API pages can list those that mention them. Starlight's are known. */
  guides?: GuideSettings;
}

/**
 * The Astro integration, for sites without Starlight. It adds the API pages below `route`, and checks them after a
 * build. The site has to define the content collection itself: see `cppLoader`.
 */
export function varde(input: VardeOptions, { layout, guides }: SiteSettings = {}): AstroIntegration {
  const options = parseOptions(input);
  const problems = new Problems();
  let run: Run;
  return {
    name: "varde",
    hooks: {
      "astro:config:setup": ({ config, command, updateConfig, createCodegenDir, injectRoute, injectScript, addMiddleware, logger }) => {
        const theme = resolveTheme(options.theme);
        const fonts = resolveFonts(theme.fonts, fileURLToPath(new URL("package.json", config.root)));
        // A real file, which people can also look at to see which variables there are.
        const folder = createCodegenDir();
        mkdirSync(folder, { recursive: true });
        const file = fileURLToPath(new URL("theme.css", folder));
        writeFileSync(file, themeCss(theme, fonts.families));

        run = {
          options,
          root: fileURLToPath(config.root),
          command,
          problems,
          settings: { base: config.base, route: options.route, ending: endingOf(config) },
          loaded: null,
          live: null,
          flexible: [],
          guides: [],
          guideSettings: guides ?? null,
          readGuide: async (body, path, links) => (await import("./guides/files.ts")).readGuide(body, resolve(run.root, path), options.math.guides, links),
          readExample: async (path) => {
            run.live?.watchExamples(examplePaths(options, run.root, path));
            const headers = Object.keys(run.loaded?.sources ?? {});
            return (await import("./guides/files.ts")).readExample(path, { options, root: run.root, headers });
          },
          load: async (context) => (await import("./loader.ts")).loadPages(context, run),
        };
        if (command === "dev") {
          run.live = new Live(run, createReader(), logger);
          injectScript("page", `import ${importable(fileURLToPath(new URL(`./notice.${import.meta.url.endsWith(".ts") ? "ts" : "js"}`, import.meta.url)))};`);
        }
        // When Astro restarts, the old server may have to go on: see `astro:server:setup`.
        if (command !== "dev" || !currentRun()?.live) startRun(run);
        problems.set("setup", contrastWarnings(theme).map((message) => (
          { rule: "low-contrast", severity: "warning", message, suggestion: null, file: null, line: 0, column: 0 }
        )));

        const settings = { ...run.settings, macros: options.math.macros, namespaces: options.namespaces, guides: run.guideSettings };
        const modules = {
          // Not `injectScript("page-ssr")`: Astro 7.5.3 leaves that out of injected routes, which all of Starlight's are.
          [THEME_MODULE]: loadStyles([...fonts.styles, file, ...(options.math.guides ? [beside("components/katex.css")] : []), beside("components/guide.css")]),
          [CONFIG_MODULE]: Object.entries(settings).map(([name, value]) => `export const ${name} = ${JSON.stringify(value)};`).join("\n"),
          [LAYOUT_MODULE]: `export { default } from ${importable(
            layout === undefined ? fileURLToPath(new URL("./Layout.astro", import.meta.url)) : resolve(fileURLToPath(config.root), layout),
          )};`,
        };
        // Astro keeps rendered Markdown until its configuration changes, and Expressive Code writes the name of its
        // style sheet, which depends on the colours, into it. Astro ignores this key, but notices the change.
        updateConfig({ varde: { theme, math: options.math, format: FORMAT } } as object);
        const katex = findPackage("katex", [import.meta.url]);
        const folders = [beside("."), ...fonts.folders, ...(katex === null ? [] : [realpathSync(katex)])];
        updateConfig({ vite: { plugins: [virtualModules(modules), servedFolders(folders)] } });
        // At the end of the list: Starlight's sitemap comes after its plugins.
        updateConfig({ integrations: [check] });
        injectRoute({ pattern: `${options.route}/[...path]`, entrypoint: new URL("./Route.astro", import.meta.url) });

        if (!addLinks(config.markdown.processor, options.math.guides)) {
          logger.info(`The Markdown processor "${config.markdown.processor.name}" is not Sätteri, so only links with cpp: work in guides, not names in backticks or formulas`);
        }
        // Compiled, these are JavaScript, like this file.
        const extension = import.meta.url.endsWith(".ts") ? "ts" : "js";
        for (const type of Object.keys(PICTURE_TYPES)) {
          injectRoute({ pattern: `${options.route}/${IMAGES}/[name]${type}`, entrypoint: new URL(`./images.${extension}`, import.meta.url) });
        }
        addMiddleware({ entrypoint: beside(`guides/middleware.${extension}`), order: "post" });
        // For formulas in guides that are too wide.
        if (options.math.guides) injectScript("page", `import ${importable(beside(`client.${extension}`))};`);
      },
      "astro:config:done": ({ config }) => {
        if (config.experimental.parallelPrerender) throw new Error("varde does not work with `experimental.parallelPrerender`: problems that are found while pages are made would get lost, and the lists of guides too. Remove it from the Astro configuration");
      },
      "astro:routes:resolved": ({ routes }) => {
        run.flexible = routes.filter(({ isPrerendered, type }) => !isPrerendered || type === "redirect").map(({ patternRegex }) => patternRegex);
      },
      "astro:server:setup": ({ server, refreshContent }) => {
        // Only now is it certain that Astro does not go on with the server from before, as it does after a mistake in
        // its configuration.
        const previous = currentRun();
        if (previous && previous !== run) run.live?.takeOver(previous);
        startRun(run);
        // Vite calls this for each server that it makes when it restarts.
        run.live?.attach(server, async () => refreshContent?.(REFRESH));
      },
      "astro:server:done": () => run.live?.close(),
    },
  };
}

/** Checks a finished build. An integration of its own, because it has to come after those that still add files to it. */
const check: AstroIntegration = {
  name: "varde/check",
  hooks: {
    "astro:build:done": async ({ dir, logger }) => {
      const run = currentRun();
      if (!run?.loaded) throw new Error('The C++ pages have no content. Add `cpp: defineCollection({ loader: cppLoader() })` to src/content.config.ts, with cppLoader from "varde/loader"');
      if (!run.hasRendered) throw new Error("The API pages were made in another process, as some adapters and prerenderers do. varde can't check them then, because the problems that they report, and the guides that mention them, are missing. With Cloudflare's adapter, write `cloudflare({ prerenderEnvironment: \"node\" })`");
      // Loaded only now: a development server has no use for it.
      const { checkBuild, finishBuild } = await import("./report.ts");
      const started = performance.now();
      run.problems.set("check", checkBuild(fileURLToPath(dir), run.loaded, run));
      logger.info(`Checked the pages in ${((performance.now() - started) / 1000).toFixed(1)} s`);
      finishBuild(run, isCI(process.env), logger);
    },
  },
};

const beside = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

/**
 * Adds the plugin for guides, unless the site has it already. Astro makes the settings of its Markdown processor for
 * integrations to change; Starlight adds its own plugins in the same way. False if the processor is another one.
 */
export function addLinks(processor: AstroConfig["markdown"]["processor"], math: boolean): boolean {
  if (processor.name !== "satteri") return false;
  const options = processor.options as { mdastPlugins?: unknown[]; features?: { math?: boolean } };
  const plugins = (options.mdastPlugins ??= []);
  // First, while everything is where it is in the file.
  if (!plugins.some((plugin) => (plugin as { name?: string }).name === PLUGIN)) plugins.unshift(cppLinks());
  if (math && options.features?.math === undefined) options.features = { ...options.features, math: true };
  return true;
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

/**
 * Lets the development server send files from these folders. By default it sends only those of the project, and varde and
 * its fonts are somewhere else when `node_modules` has a link to them, as after `npm install ../varde`.
 */
const servedFolders = (folders: string[]) => ({
  name: "varde:folders",
  // Not as a setting: that would replace the default.
  configResolved: ({ server }: { server: { fs: { allow: string[] } } }) => void server.fs.allow.push(...folders.map((path) => path.replaceAll("\\", "/"))),
});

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
