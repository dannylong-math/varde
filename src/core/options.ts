/**
 * The options of SPEC.md section 5: names, defaults and checks.
 *
 * ## Sharing options between Astro and the command line
 *
 * The command line cannot read them out of `astro.config.mjs`, where they are inside a function call. So keep
 * them in a file of their own, `varde.config.mjs`, next to `astro.config.mjs`:
 *
 * ```js
 * // varde.config.mjs
 * import { defineConfig } from "varde";
 *
 * export default defineConfig({
 *   headers: ["../include/*.hpp"],
 *   namespaces: ["fugacity"],
 *   compile: { includes: ["../include"] },
 * });
 * ```
 *
 * ```js
 * // astro.config.mjs
 * import varde from "./varde.config.mjs";
 * // ...
 * plugins: [cppDocs(varde)]
 * ```
 *
 * `varde doctor` looks for `varde.config.mjs` in the current folder; `--config` names another file.
 * Relative paths are relative to the folder of the config file, which is also Astro's project root.
 */
import { z } from "zod";
import { explainOptions } from "./option-errors.ts";

const path = z.string().min(1);
/** A CSS colour. What would end the CSS declaration is refused here, before it can break the whole style sheet. */
const color = z.string().regex(/^[^;{}]+$/, "Expected a CSS colour such as #8c2f1b");

const compile = z.strictObject({
  /**
   * The C++ standard, as in `-std=`. Default: the one in `compileCommands`, or else `c++23`.
   */
  std: z.string().regex(/^(c|gnu)\+\+\w+$/, "Expected a standard such as c++23").optional(),
  /** Folders to search for includes. Default: none. */
  includes: z.array(path).default([]),
  /** Macros to define, as `NAME` or `NAME=value`. Default: none. */
  defines: z.array(z.string().regex(/^[A-Za-z_]\w*(\(.*\))?(=.*)?$/s, "Expected NAME or NAME=value")).default([]),
  /** Other arguments for Clang, such as `-stdlib=libc++`. Default: none. */
  arguments: z.array(z.string().min(1)).default([]),
  /**
   * CMake's `compile_commands.json`, to take include folders, defines and the standard from. The settings
   * above are added to it.
   */
  compileCommands: path.optional(),
});

const include = z.strictObject({
  /** Show public symbols without documentation, marked as such. Default: true. */
  undocumented: z.boolean().default(true),
  /** Show protected members. Default: true. */
  protected: z.boolean().default(true),
  /** Show private members. Default: true. */
  private: z.boolean().default(true),
  /** Namespaces to hide: by name, at any depth, or by full name such as `a::detail`. Default: `detail` and `impl`. */
  internalNamespaces: z.array(z.string().min(1)).default(["detail", "impl"]),
});

const families = z.strictObject({
  /** Make a family of each `@name` block outside a class. Default: true. */
  names: z.boolean().default(true),
  /** Which Doxygen groups are families: decided by the rules in section 7.2, none, or those with these ids. */
  groups: z.union([z.enum(["auto", "off"]), z.array(z.string().min(1))]).default("auto"),
});

const units = z.strictObject({
  /** Recognise `[unit]` at the end of a description. Default: true. */
  enabled: z.boolean().default(true),
  /** Unit symbols to accept besides the built-in ones. Default: none. */
  extraSymbols: z.array(z.string().regex(/^[^\s\d^*·/()⁻⁰¹²³⁴⁵⁶⁷⁸⁹][^\s^*·/()⁻⁰¹²³⁴⁵⁶⁷⁸⁹]*$/, "Expected a single symbol such as bar, without powers, products or fractions")).default([]),
});

const isPattern = (source: string): boolean => {
  try {
    return Boolean(new RegExp(source, "u"));
  } catch {
    return false;
  }
};

const comments = z.strictObject({
  /**
   * Commands of your own, as with `ALIASES` of Doxygen: `{ license: "@note See the license of \\1." }` is written
   * `@license{MIT}`. `\\1` to `\\9` stand for what is in the braces, between commas. Default: none.
   */
  aliases: z.record(z.string().regex(/^[A-Za-z]\w*$/, "Expected a name such as license"), z.string()).default({}),
  /** Read `$ ... $` as a formula, and `$$ ... $$` as one on a line of its own. Default: false, as in Doxygen. */
  dollars: z.boolean().default(false),
  /** Folders in which `@image` looks for files. The project's own folder always counts. Default: none. */
  images: z.array(path).default([]),
  /** The BibTeX file, or files, that `@cite` refers to. Default: none. */
  bibliography: z.union([path, z.array(path)]).default([]),
  /**
   * Addresses for ids in `@ref` that another site has, by regular expressions for the whole id. `\\1` stands for the
   * first group in it, as in `{ "step_(\\w+)": "https://example.org/step_\\1.html" }`. What the project has itself comes
   * first. Default: none.
   */
  externalRefs: z.record(z.string(), z.string().regex(/^(https?:\/\/|\/)/, "Expected an address such as https://example.org/\\1.html"))
    .superRefine((refs, context) => {
      for (const [pattern, url] of Object.entries(refs)) {
        const add = (message: string): void => context.addIssue({ code: "custom", path: [pattern], message });
        if (!isPattern(pattern)) {
          add(`Its name ${pattern} is not a regular expression`);
          continue;
        }
        // With an empty alternative it always matches, and the result has a place for each group.
        const count = (new RegExp(`${pattern}|`, "u").exec("") as RegExpExecArray).length - 1;
        const missing = [...url.matchAll(/\\(\d)/g)].find(([, index]) => Number(index) > count);
        if (missing) add(`${url} has ${missing[0]}, but its name ${pattern} has ${count === 1 ? "only one group" : `${count} groups`} in brackets`);
      }
    })
    .default({}),
});

const math = z.strictObject({
  /** KaTeX macros, such as `{ "\\R": "\\mathbb{R}" }`. Default: none. */
  macros: z.record(z.string(), z.string()).default({}),
  /**
   * Also show formulas on hand-written pages: `$x$` in a line and `$$` around a block. Default: true, unless
   * `features.math` of Astro's Markdown processor says something.
   */
  guides: z.boolean().default(true),
});

const lint = z.strictObject({
  /** Report public symbols without documentation. Default: false. */
  undocumented: z.boolean().default(false),
});

const colors = z.strictObject({
  accent: color.optional(),
  background: color.optional(),
  text: color.optional(),
});

/** Everything that is left out comes from the preset. */
const theme = z.strictObject({
  /** Default: `article`. */
  preset: z.enum(["article", "neutral", "slate"]).default("article"),
  colors: z.strictObject({ light: colors.prefault({}), dark: colors.prefault({}) }).prefault({}),
  /** Font family names. */
  fonts: z
    .strictObject({
      prose: z.string().min(1).optional(),
      headings: z.string().min(1).optional(),
      interface: z.string().min(1).optional(),
      code: z.string().min(1).optional(),
    })
    .prefault({}),
  /** Reading width, as a CSS length such as `46rem`. */
  width: z.string().regex(/^\d+(\.\d+)?(rem|em|ch|px)$/, "Expected a CSS length such as 46rem").optional(),
});

export const optionsSchema = z.strictObject({
  /** The headers to document, as glob patterns. Required. */
  headers: z.array(path).min(1),
  /** Files with only documentation comments, as glob patterns. Default: none. */
  docs: z.array(path).default([]),
  /**
   * Glob patterns for files to leave out of `headers` and `docs`, such as a header that undefines macros for all that
   * are read after it. Other headers can still include them. Default: none.
   */
  exclude: z.array(path).default([]),
  /** Folders in which `@snippet` looks for example files. The project's own folder always counts. Default: none. */
  examples: z.array(path).default([]),
  /**
   * The namespaces to document, with everything inside them. `::` is the global one, and so stands for everything.
   * Required.
   */
  namespaces: z.array(z.string().regex(/^(::|[A-Za-z_]\w*(::[A-Za-z_]\w*)*)$/, "Expected a name such as a::b, or ::")).min(1),
  compile: compile.prefault({}),
  /** Where the API pages are, below Astro's `base`. Default: `/api`. */
  route: z.string().regex(/^(\/[\w.~-]+)+$/, "Expected a path such as /api").default("/api"),
  /** Web address of the repository, for links to the source. Default: no such links. */
  repo: z.url({ protocol: /^https?$/, error: "Expected an address such as https://github.com/me/library" }).optional(),
  /** Branch, tag or commit that these links lead to. Default: the commit that is checked out. */
  ref: z.string().regex(/^[^\s?#]+$/, "Expected a branch, tag or commit").optional(),
  /**
   * The folder that corresponds to the root of the repository, for headers outside git, such as a downloaded release.
   * It needs `ref`. Default: the folder with `.git` above the headers.
   */
  repoRoot: path.optional(),
  include: include.prefault({}),
  families: families.prefault({}),
  units: units.prefault({}),
  math: math.prefault({}),
  comments: comments.prefault({}),
  lint: lint.prefault({}),
  theme: theme.prefault({}),
  /**
   * When warnings also stop `astro build`: only in CI, always or never. Errors always do. Using declarations and what
   * is not about the headers, such as low contrast, are only listed. The development server never stops. Default: `ci`.
   */
  strict: z.enum(["ci", "always", "never"]).default("ci"),
  /**
   * The libclang to use: the library file, or the folder that LLVM is installed in. Default: the environment
   * variable `VARDE_LIBCLANG`, or else the newest one that is installed.
   */
  libclang: path.optional(),
});

/** What people write. */
export type VardeOptions = z.input<typeof optionsSchema>;
/** Checked options, with all defaults filled in. */
export type ResolvedOptions = z.output<typeof optionsSchema>;
export type CompileOptions = ResolvedOptions["compile"];

export class OptionsError extends Error {
  override name = "OptionsError";
}

/** Checks the options and fills in the defaults. Throws an `OptionsError` that lists every mistake. */
export function parseOptions(input: unknown): ResolvedOptions {
  const result = optionsSchema.safeParse(input);
  if (!result.success) throw new OptionsError(`Invalid varde options:\n${explainOptions(result.error, optionsSchema, input).map((line) => `- ${line}`).join("\n")}`);
  return result.data;
}

/** Returns its argument. It exists so that editors can check and complete `varde.config.mjs`. */
export function defineConfig(options: VardeOptions): VardeOptions {
  return options;
}
