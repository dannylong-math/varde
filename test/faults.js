/**
 * Faults that some test must notice: SPEC.md section 11.6. `scripts/test-faults.js` tries them.
 *
 * @typedef {object} Fault
 * @property {string} name What goes wrong.
 * @property {string} file The file to change.
 * @property {string} from Text that this file contains exactly once.
 * @property {string} to What to put there.
 * @property {{ site: string, tests: string }} [browser] For what only a browser can see: the site to build, and a
 *   pattern for the names of the tests to run. Without it, everything that Vitest runs.
 */

const DEMO = { site: "demo-article", tests: "article, (phone|laptop), light" };
const SIDEBAR = { site: "fugacity-article", tests: "Fugacity article, laptop the menu" };
const SEARCH = { site: "fugacity-article", tests: "the search article: (Nasa7::SpeciesInput|calc_pressure)$" };

/** @type {Fault[]} */
export const FAULTS = [
  // ------------------------------------------------------------ Clang: reading the headers
  {
    name: "drop an overload",
    file: "src/clang/read.ts",
    from: "decls: decls.sort(",
    to: "decls: decls.filter((one, i) => !['function', 'method'].includes(one.kind) || decls.findIndex((other) => other.qualifiedName === one.qualifiedName) === i).sort(",
  },
  {
    name: "take bytes for characters after a letter such as é",
    file: "src/clang/source.ts",
    from: "return this.#indexes ? (this.#indexes[byte] as number) : byte;",
    to: "return byte;",
  },
  {
    name: "say nothing about code that the preprocessor skips",
    file: "src/clang/read.ts",
    from: ".filter(({ startLine, endLine }) => startLine <= endLine);",
    to: ".filter(() => false);",
  },
  {
    name: "hide the errors of Clang",
    file: "src/clang/read.ts",
    from: "diagnostics: [...problems, ...diagnostics],",
    to: "diagnostics: problems,",
  },
  // ------------------------------------------------------------ comments
  {
    name: "drop a formula",
    file: "src/core/comments/commands.ts",
    from: 'return inline({ type: "math", tex: tex.trim() });',
    to: 'return inline({ type: "text", text: "" });',
  },
  {
    name: "delete a precondition while reading",
    file: "src/core/comments/parse.ts",
    from: '      case "note":\n        builder.body.push(',
    to: '      case "note":\n        if (section.kind !== "pre") builder.body.push(',
  },
  {
    name: "cut the text of a command at the end of its first line",
    file: "src/core/comments/parse.ts",
    from: "    let list: number | null = null;\n",
    to: "    if (limit > start) return endOfLine(start, limit);\n    let list: number | null = null;\n",
  },
  {
    name: "turn J/mol into J mol",
    file: "src/core/comments/units.ts",
    from: "power: -power }))",
    to: "power }))",
  },
  {
    name: "join a comment to the one above it, which is about something else",
    file: "src/core/comments/scan.ts",
    from: "  if (next.line !== comment.range.endLine + 1) return false;\n",
    to: "  if (next.line > comment.range.endLine + 2) return false;\n",
  },
  // ------------------------------------------------------------ the model
  {
    name: "attach a comment to the wrong function",
    file: "src/core/build/attach.ts",
    from: "const target = comment.trailing ? this.#before(comment.range) : this.#after(comment.range);",
    to: "const target = this.#after(comment.range);",
  },
  {
    name: "attach a comment to the function before it",
    file: "src/core/build/attach.ts",
    from: "const decl = choose(this.#byStart.get(next) ?? []);",
    to: "const decl = this.#byEnd.findLast((candidate) => candidate.range.end <= start) ?? choose(this.#byStart.get(next) ?? []);",
  },
  {
    name: "take what a header says about itself for a comment about the namespace",
    file: "src/core/build/attach.ts",
    from: "if (this.#isAboutFile(part)) this.#fileDocs(part, null);\n            else ",
    to: "",
  },
  {
    name: "link to the first of several functions that a name could mean",
    file: "src/core/build/lookup.ts",
    from: "if (visible.length === 1 || isShared) return",
    to: "if (visible.length > 0 || isShared) return",
  },
  {
    name: "link to the top of the page and not to the function",
    file: "src/core/build/lookup.ts",
    from: "anchor: visible.length === 1 ? anchor : section }",
    to: "anchor: visible.length === 1 ? null : section }",
  },
  {
    name: "show private members",
    file: "src/core/build/entities.ts",
    from: 'if (main.access === "private" && !include.private) return "private";',
    to: "",
  },
  {
    name: "link to hidden names in declarations",
    file: "src/core/build/build.ts",
    from: '(token.kind === "symbol" && placements.has(token.target))',
    to: 'token.kind === "symbol"',
  },
  {
    name: "forget a default value that only one declaration has",
    file: "src/core/build/entities.ts",
    from: "default: param.default ?? find(decls, (decl) => decl.params[i]?.default)",
    to: "default: param.default",
  },
  {
    name: "lose the second comment about the same function",
    file: "src/core/build/documents.ts",
    from: "body: [...first.body, ...added],",
    to: "body: first.body,",
  },
  {
    name: "forget to report a parameter that does not exist",
    file: "src/core/build/build.ts",
    from: "    ...visible.flatMap((entity) => checkParams(entity, documents.ofSymbol(entity), sources)),\n",
    to: "",
  },
  {
    name: "lose a comment without a word",
    file: "src/core/build/build.ts",
    from: "    ...attached.problems,\n",
    to: "",
  },
  // ------------------------------------------------------------ the site
  {
    name: "write the unit of the result nowhere",
    file: "src/astro/components/ReferenceTable.astro",
    from: "<Unit unit={docs.returns.unit} />",
    to: "",
  },
  {
    name: "leave out the preconditions on the page",
    file: "src/astro/components/ReferenceTable.astro",
    from: 'const groups = (["pre", "post", "invariant"] as const)',
    to: 'const groups = (["post", "invariant"] as const)',
  },
  {
    name: "leave out overloads without a comment",
    file: "src/astro/components/SymbolSection.astro",
    from: "{others.length > 0 && (",
    to: "{others.length > 9 && (",
  },
  {
    name: "link from a declaration to the wrong page",
    file: "src/astro/site.ts",
    from: "return page ? urls.page(page.path, placement.anchor) : null;",
    to: "return page ? urls.page(Object.values(model.pages)[0]?.path ?? \"\", placement.anchor) : null;",
  },
  {
    name: "forget the folder that a site is served from",
    file: "src/astro/urls.ts",
    from: "return `${start}/${folders}",
    to: "return `/${folders}",
  },
  {
    name: "leave functions out of the sidebar",
    file: "src/starlight/sidebar.ts",
    from: '  { title: "Functions", kinds: ["function"] },\n',
    to: "",
  },
  {
    name: "show the light colours when someone chooses dark",
    file: "src/core/theme.ts",
    from: ':root[data-theme="dark"] { ${declarations(theme.dark)}',
    to: ':root[data-theme="dark"] { ${declarations(theme.light)}',
  },
  {
    name: "link to the first line of the source and not to the function",
    file: "src/astro/data.ts",
    from: "String(line)",
    to: "String(line > 0 ? 1 : 0)",
  },
  // ------------------------------------------------------------ builds and their checks
  {
    name: "throw the old pages away before the new ones are there",
    file: "src/astro/loader.ts",
    from: "  let loaded: Loaded;\n",
    to: "  let loaded: Loaded;\n  context.store.clear();\n",
  },
  {
    name: "build with the old pages when the headers can't be read",
    file: "src/astro/loader.ts",
    from: 'if (run.command !== "dev" || !context.store.has(ENTRY)) throw error;',
    to: "if (!context.store.has(ENTRY)) throw error;",
  },
  {
    name: "let a build in CI pass with a broken link",
    file: "src/core/severity.ts",
    from: 'new Set(["unhandled-declaration",',
    to: 'new Set(["unresolved-link", "unhandled-declaration",',
  },
  {
    name: "list the problems but never stop",
    file: "src/astro/report.ts",
    from: "  throw new Error(`varde found",
    to: "  logger.error(`varde found",
  },
  {
    name: "do not check the finished pages",
    file: "src/astro/index.ts",
    from: "checkBuild(fileURLToPath(dir), run.loaded, run)",
    to: "[]",
  },
  // ------------------------------------------------------------ hand-written pages
  {
    name: "link a name in a guide to the top of the page and not to the function",
    file: "src/astro/guides/fill.ts",
    from: "as { path: string }).path, found.place.anchor)",
    to: "as { path: string }).path)",
  },
  {
    name: "say nothing about a name in a guide that does not exist",
    file: "src/astro/guides/middleware.ts",
    from: "  reportGuide(page, problems);\n",
    to: "",
  },
  {
    name: "forget the front matter when counting the lines of a guide",
    file: "src/astro/guides/plugin.ts",
    from: "line: line + before, column",
    to: "line, column",
  },
  {
    name: "make a link of each name in a guide that could be meant",
    file: "src/core/guides/names.ts",
    from: "if (!query || (query.parts.length < 2 && !query.isGlobal)) return null;",
    to: "if (!query) return null;\n    if (query.parts.length < 2) return this.link(code);",
  },
  {
    name: "ignore which parts of a symbol a guide asks for",
    file: "src/astro/guides/embed.ts",
    from: "const parts = new Set(wanted as Part[]);",
    to: "const parts = new Set(PARTS);",
  },
  {
    name: "let a build pass with an embedded name that does not exist",
    file: "src/astro/guides/embed.ts",
    from: 'problem: problemAt(position, { rule, severity: "error", message, suggestion }) });\n  // Not only',
    to: 'problem: problemAt(position, { rule, severity: "warning", message, suggestion }) });\n  // Not only',
  },
  {
    name: "show an example up to the end of its file",
    file: "src/core/build/snippets.ts",
    from: "source.slice(start, second?.index)",
    to: "source.slice(start)",
  },
  {
    name: "list drafts on the API pages",
    file: "src/astro/data.ts",
    from: 'import.meta.env.MODE !== "production" || data.draft !== true',
    to: 'import.meta.env.MODE !== "" || data.draft !== true',
  },
  {
    name: "list a guide on the API pages because of its code blocks",
    file: "src/core/guides/mentions.ts",
    from: '      case "inlineCode":\n',
    to: '      case "code":\n      case "inlineCode":\n',
  },
  {
    name: "leave the guides off the API pages",
    file: "src/astro/Route.astro",
    from: "backlinks={backlinks}",
    to: "backlinks={[]}",
  },
  {
    name: "take the prices in a guide for a formula",
    file: "src/core/guides/mentions.ts",
    from: "isMoney(written, source.charAt(end.offset)) ?",
    to: "isMoney(written, source.charAt(end.offset)) && written === \"\" ?",
  },
  {
    name: "say nothing about a link from one guide to another that leads nowhere",
    file: "src/astro/check/check.ts",
    from: "const mention = inGuide.get(target.href);",
    to: "const mention = isApi(path) ? inGuide.get(target.href) : undefined;",
  },
  // ------------------------------------------------------------ what only a browser can see
  {
    name: "remove a function's border",
    file: "src/astro/components/varde.css",
    from: "    margin-block-start: var(--varde-gap-outside);\n    border: 1px solid var(--varde-color-boundary);\n",
    to: "    margin-block-start: var(--varde-gap-outside);\n",
    browser: DEMO,
  },
  {
    name: "let the name of a function scroll away",
    file: "src/astro/components/varde.css",
    from: "    position: sticky;\n    /* Only the end",
    to: "    /* Only the end",
    browser: DEMO,
  },
  {
    name: "set functions as close together as their own parts",
    file: "src/astro/components/varde.css",
    from: "    margin-block-start: var(--varde-gap-outside);\n    border: 1px",
    to: "    margin-block-start: 2px;\n    border: 1px",
    browser: DEMO,
  },
  {
    name: "do not say in the sidebar where one is",
    file: "src/starlight/place-sidebar.ts",
    from: "isCurrent: plain(urlOf(one.path)) === here",
    to: "isCurrent: here === null",
    browser: SIDEBAR,
  },
  {
    name: "find a nested class only by its full name",
    file: "src/astro/outline.ts",
    from: 'return names.slice(heading === "full" ? 1 : 0).join(" ") || null;',
    to: "return names.length > 99 ? heading : null;",
    browser: SEARCH,
  },
];
