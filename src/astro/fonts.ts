/**
 * Finds the font files. They come from Fontsource packages, which npm installs with varde or next to it, so the
 * site serves them itself and neither visitors nor the build ask a third party.
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { FONT_ROLES } from "../core/theme.ts";
import type { FontRole } from "../core/theme.ts";

interface Fonts {
  /** Complete `font-family` values. */
  families: Record<FontRole, string>;
  /** Style sheets to load, as absolute paths. */
  styles: string[];
  /** Where these packages really are: Vite asks that, and not where a link to them is. */
  folders: string[];
}

const FALLBACKS: Record<FontRole, string> = {
  prose: "ui-serif, Georgia, serif",
  headings: "ui-serif, Georgia, serif",
  interface: "ui-sans-serif, system-ui, sans-serif",
  code: "ui-monospace, monospace",
};
/** Fonts that browsers have already. */
const GENERIC = [
  "serif", "sans-serif", "monospace", "system-ui", "ui-serif", "ui-sans-serif", "ui-monospace", "ui-rounded",
];

/** The style sheets of a package. The first of a pair that exists is enough: some fonts have an optical size axis. */
const VARIABLE_FILES = [["opsz.css", "wght.css", "index.css"], ["opsz-italic.css", "wght-italic.css"]];
const STATIC_FILES = [["400.css", "index.css"], ["400-italic.css"], ["600.css", "700.css"]];

/**
 * Looks through the `node_modules` folders above each place, as Node does. Not with `require.resolve`: Bun remembers
 * what was missing, and would not see a font that is installed while the development server runs.
 */
export function findPackage(name: string, places: string[]): string | null {
  for (const place of places) {
    for (const modules of createRequire(place).resolve.paths(name) ?? []) {
      const folder = join(modules, name);
      if (existsSync(join(folder, "package.json"))) return folder;
    }
  }
  return null;
}

/** `root` is a file in the project: packages that the project itself has installed come first. */
export function resolveFonts(names: Record<FontRole, string>, root: string): Fonts {
  const places = [root, import.meta.url];
  const styles = new Set<string>();
  const folders = new Set<string>();
  const find = (role: FontRole): string => {
    const name = names[role].trim();
    if (GENERIC.includes(name.toLowerCase())) return name;
    const slug = name.toLowerCase().replace(/[^a-z\d]+/g, "-").replace(/^-|-$/g, "");
    const variable = findPackage(`@fontsource-variable/${slug}`, places);
    const folder = variable ?? findPackage(`@fontsource/${slug}`, places);
    if (folder === null) {
      throw new Error(
        `The font "${name}" (theme.fonts.${role}) is not installed. If it is on fontsource.org, run ` +
          `"npm install @fontsource-variable/${slug}", or "npm install @fontsource/${slug}" if there is no variable ` +
          `version. For any other font, leave the option out, load the font in a style sheet of your own and set ` +
          `the CSS variable --varde-font-${role} there.`,
      );
    }
    const files = (variable === null ? STATIC_FILES : VARIABLE_FILES)
      .map((options) => options.map((file) => join(folder, file)).find((file) => existsSync(file)))
      .filter((file) => file !== undefined);
    for (const file of files) styles.add(file);
    folders.add(realpathSync(folder));
    const family = files[0] && /font-family:\s*['"]?([^;'"]+)/.exec(readFileSync(files[0], "utf8"))?.[1];
    if (!family) throw new Error(`Found no style sheet for the font "${name}" in ${folder}`);
    const sans = /sans|grotesk|grotesque/i.test(name) && role !== "code";
    return `"${family}", ${sans ? FALLBACKS.interface : FALLBACKS[role]}`;
  };
  const families = Object.fromEntries(FONT_ROLES.map((role) => [role, find(role)])) as Record<FontRole, string>;
  return { families, styles: [...styles], folders: [...folders] };
}
