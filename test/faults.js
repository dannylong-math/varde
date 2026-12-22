/**
 * Faults that some test must notice: SPEC.md section 11.6. `scripts/test-faults.js` tries them.
 *
 * @typedef {object} Fault
 * @property {string} name What goes wrong.
 * @property {string} file The file to change.
 * @property {string} from Text that this file contains exactly once.
 * @property {string} to What to put there.
 * @property {{ site: string | null, tests: string }} [browser] For what only a browser can see: the site to build, if
 *   the tests don't start their own, and a pattern for the names of the tests to run. Without it, everything that Vitest runs.
 */

const DEMO = { site: "demo-article", tests: "article, (phone|laptop), light" };
const SIDEBAR = { site: "fugacity-article", tests: "Fugacity article, laptop the menu" };
const SEARCH = { site: "fugacity-article", tests: "the search article: (Nasa7::SpeciesInput|calc_pressure)$" };
const LIVE = { site: null, tests: "live\\.browser.* (a symbol is edited|broken code leaves|a restart by Astro)" };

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
    from: "    const started = performance.now();\n    showModel(",
    to: "    const started = performance.now();\n    context.store.set({ id: ENTRY, data: {} });\n    showModel(",
  },
  {
    name: "build with the old pages when the headers can't be read",
    file: "src/astro/loader.ts",
    from: "    showModel(run, read(run.options, run.root));\n",
    to: "    try {\n      showModel(run, read(run.options, run.root));\n    } catch (error) {\n      if (context.store.has(ENTRY)) return;\n      throw error;\n    }\n",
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
    from: "checkBuild(fileURLToPath(dir), run.loaded, run.settings)",
    to: "[]",
  },
  // ------------------------------------------------------------ live preview
  {
    name: "show what was read before the last change",
    file: "src/astro/latest.ts",
    from: "if (this.#settled !== this.#changes) continue;",
    to: "if (this.#changes < 0) continue;",
  },
  {
    name: "read a file that is only half saved",
    file: "src/astro/latest.ts",
    from: "setTimeout(resolve, this.#delay)",
    to: "setTimeout(resolve, 0 * this.#delay)",
  },
  {
    name: "replace good pages with those of broken code",
    file: "src/astro/live.ts",
    from: "if (errors.length > 0) {",
    to: "if (errors.length > 999) {",
  },
  {
    name: "keep every change back in a project that has errors already",
    file: "src/astro/live.ts",
    from: "newProblems(before.model.problems.filter(isIncomplete), problems.filter(isIncomplete))",
    to: "newProblems([], problems.filter(isIncomplete))",
  },
  {
    name: "still complain after the code has been repaired",
    file: "src/astro/live.ts",
    from: '    this.#notify("code", null);\n',
    to: "",
  },
  {
    name: "do not notice new headers",
    file: "src/astro/live.ts",
    from: "(this.#patterns.matches(path) || this.#inputs.has(path))",
    to: "this.#inputs.has(path)",
  },
  {
    name: "leave the store empty after Astro has emptied it",
    file: "src/astro/loader.ts",
    from: "  if (!run.loaded) return;\n",
    to: "  if (!run.loaded || run.live?.notices.length) return;\n",
  },
  {
    name: "wait forever for a process that has crashed",
    file: "src/astro/reader.ts",
    from: '.on("exit", onExit)',
    to: "",
  },
  {
    name: "leave the process that reads the headers behind",
    file: "src/astro/reader-process.ts",
    from: 'process.on("disconnect", () => process.exit());\n',
    // Not forever, because it would keep this script waiting too.
    to: "setTimeout(() => process.exit(), 40_000);\n",
  },
  {
    name: "read again but leave the pages as they are",
    file: "src/astro/index.ts",
    from: "refreshContent?.(REFRESH)",
    to: "void refreshContent",
    browser: LIVE,
  },
  {
    name: "wait too long before reading again",
    file: "src/astro/live.ts",
    from: "const DELAY = 60;",
    to: "const DELAY = 3000;",
    browser: { site: null, tests: "live\\.browser.* an edit is seen" },
  },
  {
    name: "say only in the terminal that the code is broken",
    file: "src/astro/notice.ts",
    from: '  import.meta.hot.on("varde:notices", show);\n',
    to: "",
    browser: LIVE,
  },
  {
    name: "forget the good pages when Astro restarts",
    file: "src/astro/index.ts",
    from: "run.loaded = previous.loaded;",
    to: "run.loaded = null;",
    browser: LIVE,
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
