import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parseOptions } from "../core/options.ts";
import type { VardeOptions } from "../core/options.ts";
import { FONT_ROLES, PRESET_NAMES, resolveTheme } from "../core/theme.ts";
import { codeThemes } from "../starlight/code-theme.ts";
import { cppDocs } from "../starlight/index.ts";
import { resolveFonts } from "./fonts.ts";
import { addLinks, cppLinks, CONFIG_MODULE, LAYOUT_MODULE, loadStyles, THEME_MODULE, varde, virtualModules } from "./index.ts";
import { PLUGIN } from "./guides/plugin.ts";
import { currentRun } from "./run.ts";

let folder: string;
let root: string;
// Not outside of this: when `-t` leaves out every test of a file, Vitest runs the file, but not `afterAll`.
beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "varde-theme-"));
  root = join(folder, "package.json");
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));
const options = (theme: VardeOptions["theme"] = {}): VardeOptions => ({ headers: ["a.hpp"], namespaces: ["a"], theme });
const themeOf = (theme: VardeOptions["theme"]) => resolveTheme(parseOptions(options(theme)).theme);

function install(name: string, files: Record<string, string>): void {
  const place = join(folder, "node_modules", name);
  mkdirSync(place, { recursive: true });
  for (const [file, content] of Object.entries({ "package.json": "{}", ...files })) writeFileSync(join(place, file), content);
}

describe("resolveFonts", () => {
  it.each(PRESET_NAMES)("finds the fonts of the preset %s in varde's own packages", (preset) => {
    const { families, styles } = resolveFonts(themeOf({ preset }).fonts, root);
    for (const role of FONT_ROLES) expect(families[role]).toMatch(/^"[^"]+", (ui-|system-ui)/);
    for (const style of styles) {
      const css = readFileSync(style, "utf8");
      expect(css).toContain("@font-face");
      // Font files are next to the style sheet, so nothing comes from another server.
      expect(css).not.toMatch(/url\(["']?(https?:)?\/\//);
    }
  });

  it("uses a font that the project has installed", () => {
    install("@fontsource/my-own-sans", { "400.css": "@font-face { font-family: 'My Own Sans'; }", "700.css": "" });
    const { families, styles } = resolveFonts({ ...themeOf({}).fonts, prose: "My Own Sans" }, root);
    expect(families.prose).toBe(`"My Own Sans", ui-sans-serif, system-ui, sans-serif`);
    expect(styles.filter((style) => style.includes("my-own-sans")).map((style) => style.split("/").at(-1))).toEqual(["400.css", "700.css"]);
  });

  it("says where the fonts really are, also when the project has a link to them", () => {
    const real = join(realpathSync(folder), "elsewhere/linked");
    mkdirSync(real, { recursive: true });
    writeFileSync(join(real, "package.json"), "{}");
    writeFileSync(join(real, "400.css"), "@font-face { font-family: Linked; }");
    mkdirSync(join(folder, "node_modules/@fontsource"), { recursive: true });
    symlinkSync(real, join(folder, "node_modules/@fontsource/linked"));
    expect(resolveFonts({ prose: "Linked", headings: "serif", interface: "serif", code: "serif" }, root).folders).toEqual([real]);
  });

  it("leaves generic names to the browser", () => {
    expect(resolveFonts({ prose: "system-ui", headings: "serif", interface: "sans-serif", code: "monospace" }, root)).toEqual({
      families: { prose: "system-ui", headings: "serif", interface: "sans-serif", code: "monospace" },
      styles: [],
      folders: [],
    });
  });

  it("says what to do about a font that isn't there", () => {
    expect(() => resolveFonts({ ...themeOf({}).fonts, code: "Fira Code" }, root)).toThrow(
      /"Fira Code" \(theme\.fonts\.code\) is not installed.*npm install @fontsource-variable\/fira-code/,
    );
    install("@fontsource/empty", {});
    expect(() => resolveFonts({ ...themeOf({}).fonts, code: "Empty" }, root)).toThrow("Found no style sheet");
  });
});

describe("the integration", () => {
  it("writes the style sheet, loads it with the fonts, adds the pages and warns about contrast", async () => {
    const updateConfig = vi.fn<(config: { vite?: { plugins: ReturnType<typeof virtualModules>[] } }) => void>();
    const injectRoute = vi.fn();
    const place = pathToFileURL(`${folder}/generated/`);
    const addMiddleware = vi.fn();
    const processor = { name: "satteri", options: { mdastPlugins: [{ name: "other" }], features: { math: undefined, directive: true } } };
    await varde(options({ colors: { light: { accent: "#e0957f" } } })).hooks["astro:config:setup"]?.({
      config: { root: pathToFileURL(`${folder}/`), base: "/docs", build: { format: "directory" }, trailingSlash: "never", markdown: { processor } },
      command: "build", injectRoute, injectScript: vi.fn(), addMiddleware, updateConfig, createCodegenDir: () => place,
    } as never);

    expect(currentRun()?.problems.all()).toContainEqual(expect.objectContaining({ rule: "low-contrast", message: expect.stringContaining("Low contrast in light mode: accent #e0957f") }));
    expect(currentRun()?.settings).toEqual({ base: "/docs", route: "/api", ending: "" });
    expect(injectRoute).toHaveBeenCalledWith({ pattern: "/api/[...path]", entrypoint: new URL("./Route.astro", import.meta.url) });
    expect(readFileSync(new URL("theme.css", place), "utf8")).toContain("--varde-color-accent: #e0957f;");
    const [plugin, folders] = updateConfig.mock.calls.flatMap(([config]) => config.vite?.plugins ?? []);
    const code = plugin?.load(`\0${THEME_MODULE}`);
    expect(code).toContain(`import ${JSON.stringify(fileURLToPath(new URL("theme.css", place)))};`);
    expect(code).toContain("source-serif-4");
    expect(plugin?.load(`\0${CONFIG_MODULE}`)).toContain('export const ending = "";');
    expect(plugin?.load(`\0${LAYOUT_MODULE}`)).toContain("Layout.astro");
    const server = { fs: { allow: ["/project"] } };
    (folders as unknown as { configResolved: (config: object) => void }).configResolved({ server });
    expect(server.fs.allow).toEqual(["/project", fileURLToPath(new URL(".", import.meta.url)), ...["source-serif-4", "inter", "jetbrains-mono", "katex"].map((name) => expect.stringMatching(new RegExp(`/${name}$`)) as string)]);
    expect(addMiddleware).toHaveBeenCalledWith({ order: "post", entrypoint: expect.stringMatching(/guides\/middleware\.ts$/) as string });
    expect(processor.options.mdastPlugins.map(({ name }) => name)).toEqual([PLUGIN, "other"]);
    expect(processor.options.features).toEqual({ math: true, directive: true });
  });

  it("adds the plugin for guides only once, and leaves other processors and settings alone", () => {
    const own = { name: "satteri", options: { mdastPlugins: [{ name: "other" }, cppLinks()], features: { math: false } } };
    expect(addLinks(own as never, true)).toBe(true);
    expect(own.options.mdastPlugins.map(({ name }) => name)).toEqual(["other", PLUGIN]);
    expect(own.options.features).toEqual({ math: false });
    const plain: { name: string; options: { features?: unknown; mdastPlugins?: unknown[] } } = { name: "satteri", options: {} };
    addLinks(plain as never, false);
    expect(plain.options.mdastPlugins).toHaveLength(1);
    expect(plain.options.features).toBeUndefined();
    expect(addLinks({ name: "unified", options: {} } as never, true)).toBe(false);
  });

  it("only answers for its own module", () => {
    const plugin = virtualModules({ [THEME_MODULE]: loadStyles(["/a.css"]) });
    expect(plugin.resolveId(THEME_MODULE)).toBe(`\0${THEME_MODULE}`);
    expect(plugin.resolveId("other")).toBeUndefined();
    expect(plugin.load("other")).toBeUndefined();
  });
});

describe("the Starlight plugin", () => {
  type Config = { customCss?: string[]; expressiveCode?: unknown; components?: Record<string, string> };
  async function setup(config: Config, theme?: VardeOptions["theme"]): Promise<Config> {
    let result = config;
    await cppDocs(options(theme)).hooks["config:setup"]?.({
      config, addIntegration: vi.fn(), addRouteMiddleware: vi.fn(), updateConfig: (change: Config) => (result = { ...result, ...change }),
    } as never);
    return result;
  }

  it("loads the theme before the site's own style sheets, so that those win", async () => {
    const { customCss = [] } = await setup({ customCss: ["./mine.css"] });
    expect(customCss).toEqual([THEME_MODULE, expect.stringMatching(/starlight\.css$/), "./mine.css"]);
    expect(dirname(customCss[1] ?? "")).toMatch(/src\/starlight$/);
  });

  it("has a title component for long names, unless the site has its own", async () => {
    expect(await setup({ components: { Footer: "./F.astro" } })).toMatchObject({ components: { Footer: "./F.astro", PageTitle: expect.stringMatching(/starlight\/PageTitle\.astro$/) as string } });
    expect(await setup({ components: { PageTitle: "./T.astro" } })).toMatchObject({ components: { PageTitle: "./T.astro" } });
  });

  it("gives code blocks the colours of the theme, unless the site has chosen its own", async () => {
    expect(await setup({})).toMatchObject({ expressiveCode: { themes: [{ type: "dark" }, { type: "light" }] } });
    expect(await setup({ expressiveCode: true })).toMatchObject({ expressiveCode: { themes: [{ type: "dark" }, { type: "light" }] } });
    expect(await setup({ expressiveCode: { themes: ["nord"] } })).toMatchObject({ expressiveCode: { themes: ["nord"] } });
    expect(await setup({ expressiveCode: false })).toMatchObject({ expressiveCode: false });
    expect(codeThemes(themeOf({ colors: { dark: { text: "white" } } }))).toBeNull();
  });
});
