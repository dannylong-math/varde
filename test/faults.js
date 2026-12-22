/**
 * Faults that some test must notice: SPEC.md section 11.6. `scripts/test-faults.js` tries them.
 *
 * @typedef {object} Fault
 * @property {string} name What goes wrong.
 * @property {string} noticedBy The test that has to fail, as a part of its full name. That some test fails is not
 *   enough: it could be for another reason, such as a crash.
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
    noticedBy: "Fugacity (SPEC.md 11.8) has the right numbers of declarations",
    file: "src/clang/read.ts",
    from: "decls: decls.sort(",
    to: "decls: decls.filter((one, i) => !['function', 'method'].includes(one.kind) || decls.findIndex((other) => other.qualifiedName === one.qualifiedName) === i).sort(",
  },
  {
    name: "take bytes for characters after a letter such as é",
    noticedBy: "fixtures reads unicode",
    file: "src/clang/source.ts",
    from: "return this.#indexes ? (this.#indexes[byte] as number) : byte;",
    to: "return byte;",
  },
  {
    name: "say nothing about code that the preprocessor skips",
    noticedBy: "problems count the comments in skipped code",
    file: "src/clang/read.ts",
    from: ".filter(({ startLine, endLine }) => startLine <= endLine);",
    to: ".filter(() => false);",
  },
  {
    name: "hide the errors of Clang",
    noticedBy: "fixtures reads missing-include",
    file: "src/clang/read.ts",
    from: "diagnostics: [...problems, ...diagnostics],",
    to: "diagnostics: problems,",
  },
  // ------------------------------------------------------------ comments
  {
    name: "drop a formula",
    noticedBy: "shows every formula of the comments",
    file: "src/core/comments/commands.ts",
    from: 'return inline({ type: "math", tex: tex.trim() });',
    to: 'return inline({ type: "text", text: "" });',
  },
  {
    name: "delete a precondition while reading",
    noticedBy: "a whole comment reads a function of Fugacity",
    file: "src/core/comments/parse.ts",
    from: '      case "note":\n        builder.body.push(',
    to: '      case "note":\n        if (section.kind !== "pre") builder.body.push(',
  },
  {
    name: "cut the text of a command at the end of its first line",
    noticedBy: "brief and details with @brief",
    file: "src/core/comments/parse.ts",
    from: "    let list: number | null = null;\n",
    to: "    if (limit > start) return endOfLine(start, limit);\n    let list: number | null = null;\n",
  },
  {
    name: "turn J/mol into J mol",
    noticedBy: "parseUnit reads back what formatUnit writes",
    file: "src/core/comments/units.ts",
    from: "power: -power }))",
    to: "power }))",
  },
  {
    name: "join a comment to the one above it, which is about something else",
    noticedBy: "comments of several lines a blank line between",
    file: "src/core/comments/scan.ts",
    from: "  if (next.line !== comment.range.endLine + 1) return false;\n",
    to: "  if (next.line > comment.range.endLine + 2) return false;\n",
  },
  // ------------------------------------------------------------ the model
  {
    name: "attach a comment to the wrong function",
    noticedBy: "fixtures builds the model of attach-comments",
    file: "src/core/build/attach.ts",
    from: "const target = comment.trailing ? this.#before(comment.range) : this.#after(comment.range);",
    to: "const target = this.#after(comment.range);",
  },
  {
    name: "attach a comment to the function before it",
    noticedBy: "fixtures builds the model of attach-comments",
    file: "src/core/build/attach.ts",
    from: "const decl = choose(this.#byStart.get(next) ?? []);",
    to: "const decl = this.#byEnd.findLast((candidate) => candidate.range.end <= start) ?? choose(this.#byStart.get(next) ?? []);",
  },
  {
    name: "take what a header says about itself for a comment about the namespace",
    noticedBy: "fixtures builds the model of file-openings",
    file: "src/core/build/attach.ts",
    from: "if (this.#isAboutFile(part)) this.#fileDocs(part, null);\n            else ",
    to: "",
  },
  {
    name: "take the comment of the first declaration for one about the file",
    noticedBy: "fixtures builds the model of file-openings-kept",
    file: "src/core/build/attach.ts",
    from: " || isAboutDeclaration(part.entry)",
    to: "",
  },
  {
    name: "link to the first of several functions that a name could mean",
    noticedBy: "fixtures builds the model of link-clashes",
    file: "src/core/build/lookup.ts",
    from: "if (visible.length === 1 || isShared) return",
    to: "if (visible.length > 0 || isShared) return",
  },
  {
    name: "link to the top of the page and not to the function",
    noticedBy: "fixtures builds the model of link-explicit",
    file: "src/core/build/lookup.ts",
    from: "anchor: visible.length === 1 ? anchor : section }",
    to: "anchor: visible.length === 1 ? null : section }",
  },
  {
    name: "show private members",
    noticedBy: "fixtures builds the model of visibility",
    file: "src/core/build/entities.ts",
    from: 'if (main.access === "private" && !include.private) return "private";',
    to: "",
  },
  {
    name: "link to hidden names in declarations",
    noticedBy: "fixtures builds the model of link-hidden",
    file: "src/core/build/build.ts",
    from: '(token.kind === "symbol" && placements.has(token.target))',
    to: 'token.kind === "symbol"',
  },
  {
    name: "forget a default value that only one declaration has",
    noticedBy: "documentation takes default values from any declaration",
    file: "src/core/build/entities.ts",
    from: "default: param.default ?? find(decls, (decl) => decl.params[i]?.default)",
    to: "default: param.default",
  },
  {
    name: "lose the second comment about the same function",
    noticedBy: "fixtures builds the model of redeclared-docs",
    file: "src/core/build/documents.ts",
    from: "body: [...first.body, ...added],",
    to: "body: first.body,",
  },
  {
    name: "forget to report a parameter that does not exist",
    noticedBy: "fixtures builds the model of param-checks",
    file: "src/core/build/build.ts",
    from: "    ...visible.flatMap((entity) => checkParams(entity, documents.ofSymbol(entity), sources)),\n",
    to: "",
  },
  {
    name: "lose a comment without a word",
    noticedBy: "fixtures builds the model of attach-orphans",
    file: "src/core/build/build.ts",
    from: "    ...attached.problems,\n",
    to: "",
  },
  // ------------------------------------------------------------ the site
  {
    name: "write the unit of the result nowhere",
    noticedBy: "a function's section is one labelled section with everything in it",
    file: "src/astro/components/ReferenceTable.astro",
    from: "<Unit unit={docs.returns.unit} />",
    to: "",
  },
  {
    name: "leave out the preconditions on the page",
    noticedBy: "a function's section is one labelled section with everything in it",
    file: "src/astro/components/ReferenceTable.astro",
    from: 'const groups = (["pre", "post", "invariant"] as const)',
    to: 'const groups = (["post", "invariant"] as const)',
  },
  {
    name: "leave out overloads without a comment",
    noticedBy: "a function's section puts the documented overload first and lists the others after it",
    file: "src/astro/components/SymbolSection.astro",
    from: "{others.length > 0 && (",
    to: "{others.length > 9 && (",
  },
  {
    name: "link from a declaration to the wrong page",
    noticedBy: "signatures links to other symbols, but not to itself or to what has no page",
    file: "src/astro/site.ts",
    from: "return page ? urls.page(page.path, placement.anchor) : null;",
    to: "return page ? urls.page(Object.values(model.pages)[0]?.path ?? \"\", placement.anchor) : null;",
  },
  {
    name: "forget the folder that a site is served from",
    noticedBy: "a site in a subfolder links to pages and anchors",
    file: "src/astro/urls.ts",
    from: "return `${start}/${folders}",
    to: "return `/${folders}",
  },
  {
    name: "leave functions out of the sidebar",
    noticedBy: "the sidebar has topics, then what is in none of them by namespace, with long lists closed",
    file: "src/starlight/sidebar.ts",
    from: '  { title: "Functions", kinds: ["function"] },\n',
    to: "",
  },
  {
    name: "show the light colours when someone chooses dark",
    noticedBy: "themeCss makes a variable of each value, for light, dark and the system's choice",
    file: "src/core/theme.ts",
    from: ':root[data-theme="dark"] { ${declarations(theme.dark)}',
    to: ':root[data-theme="dark"] { ${declarations(theme.light)}',
  },
  {
    name: "link to the first line of the source and not to the function",
    noticedBy: "links each function to its line in the source",
    file: "src/astro/data.ts",
    from: "String(line)",
    to: "String(line > 0 ? 1 : 0)",
  },
  // ------------------------------------------------------------ builds and their checks
  {
    name: "throw the old pages away before the new ones are there",
    noticedBy: "the loader keeps the old pages in the development server when reading fails halfway",
    file: "src/astro/loader.ts",
    from: "  let loaded: Loaded;\n",
    to: "  let loaded: Loaded;\n  context.store.clear();\n",
  },
  {
    name: "give the names of hidden symbols to the files of a server",
    noticedBy: "the loader stores what the pages need as text, and hands on the problems",
    file: "src/astro/loader.ts",
    from: "suppressed: [], problems: []",
    to: "problems: []",
  },
  {
    name: "take a declaration for shown because a longer one starts with it",
    noticedBy: "a small library has every overload, also one whose declaration is the start of another",
    file: "src/astro/check/check.ts",
    from: "sum + countIn(one, signature)",
    to: "sum + Number(one === signature)",
  },
  {
    name: "build with the old pages when the headers can't be read",
    noticedBy: "the loader stops a build when reading fails, although Astro still has the pages of the last one",
    file: "src/astro/loader.ts",
    from: 'if (run.command !== "dev" || !context.store.has(ENTRY)) throw error;',
    to: "if (!context.store.has(ENTRY)) throw error;",
  },
  {
    name: "let a build in CI pass with a broken link",
    noticedBy: "finds links of other pages to the API that lack the base",
    file: "src/core/severity.ts",
    from: 'new Set(["unhandled-declaration",',
    to: 'new Set(["unresolved-link", "unhandled-declaration",',
  },
  {
    name: "list the problems but never stop",
    noticedBy: "problems stop a build in CI with a message that has all of them, after a list of the others",
    file: "src/astro/report.ts",
    from: "  throw new Error(`varde found",
    to: "  logger.error(`varde found",
  },
  {
    name: "do not check the finished pages",
    noticedBy: "lists all mistakes in the comments with their places, and stops a build only in CI",
    file: "src/astro/index.ts",
    from: "checkBuild(fileURLToPath(dir), run.loaded, run)",
    to: "[]",
  },
  // ------------------------------------------------------------ hand-written pages
  {
    name: "link a name in a guide to the top of the page and not to the function",
    noticedBy: "fills in links, formulas and embedded parts, and lists the guides on the API pages",
    file: "src/astro/guides/fill.ts",
    from: "as { path: string }).path, found.place.anchor)",
    to: "as { path: string }).path)",
  },
  {
    name: "say nothing about a name in a guide that does not exist",
    noticedBy: "mistakes stop a strict build: a link to a name that does not exist",
    file: "src/astro/guides/middleware.ts",
    from: "  reportGuide(page, problems);\n",
    to: "",
  },
  {
    name: "forget the front matter when counting the lines of a guide",
    noticedBy: "links to names say where a wrong one is, counting the front matter",
    file: "src/astro/guides/plugin.ts",
    from: "line: line + before, column",
    to: "line, column",
  },
  {
    name: "make a link of each name in a guide that could be meant",
    noticedBy: "inline code is left alone when it could be anything",
    file: "src/core/guides/names.ts",
    from: "if (!query || (query.parts.length < 2 && !query.isGlobal)) return null;",
    to: "if (!query) return null;\n    if (query.parts.length < 2) return this.link(code);",
  },
  {
    name: "ignore which parts of a symbol a guide asks for",
    noticedBy: "embedded symbols show only the parts that are asked for",
    file: "src/astro/guides/embed.ts",
    from: "const parts = new Set(wanted as Part[]);",
    to: "const parts = new Set(PARTS);",
  },
  {
    name: "let a build pass with an embedded name that does not exist",
    noticedBy: "mistakes stop every build: an embedded name that does not exist",
    file: "src/astro/guides/embed.ts",
    from: 'problem: problemAt(position, { rule, severity: "error", message, suggestion }) });\n  // Not only',
    to: 'problem: problemAt(position, { rule, severity: "warning", message, suggestion }) });\n  // Not only',
  },
  {
    name: "show an example up to the end of its file",
    noticedBy: "example files are shown with the address of the first line",
    file: "src/core/build/snippets.ts",
    from: "source.slice(start, second?.index)",
    to: "source.slice(start)",
  },
  {
    name: "list drafts on the API pages",
    noticedBy: "fills in links, formulas and embedded parts, and lists the guides on the API pages",
    file: "src/astro/data.ts",
    from: 'import.meta.env.MODE !== "production" || data.draft !== true',
    to: 'import.meta.env.MODE !== "" || data.draft !== true',
  },
  {
    name: "list a guide on the API pages because of its code blocks",
    noticedBy: "fills in links, formulas and embedded parts, and lists the guides on the API pages",
    file: "src/core/guides/mentions.ts",
    from: '      case "inlineCode":\n',
    to: '      case "code":\n      case "inlineCode":\n',
  },
  {
    name: "leave the guides off the API pages",
    noticedBy: "fills in links, formulas and embedded parts, and lists the guides on the API pages",
    file: "src/astro/Route.astro",
    from: "backlinks={backlinks}",
    to: "backlinks={[]}",
  },
  {
    name: "take the prices in a guide for a formula",
    noticedBy: "formulas are shown with the macros of the options, and money stays money",
    file: "src/core/guides/mentions.ts",
    from: "isMoney(written, source.charAt(end.offset)) ?",
    to: "isMoney(written, source.charAt(end.offset)) && written === \"\" ?",
  },
  {
    name: "say nothing about a link from one guide to another that leads nowhere",
    noticedBy: "mistakes stop a strict build: a link to a missing page",
    file: "src/astro/check/check.ts",
    from: "const mention = inGuide.get(target.href);",
    to: "const mention = isApi(path) ? inGuide.get(target.href) : undefined;",
  },
  // ------------------------------------------------------------ what only a browser can see
  {
    name: "remove a function's border",
    noticedBy: "fugacity/pressure",
    file: "src/astro/components/varde.css",
    from: "    margin-block-start: var(--varde-gap-outside);\n    border: 1px solid var(--varde-color-boundary);\n",
    to: "    margin-block-start: var(--varde-gap-outside);\n",
    browser: DEMO,
  },
  {
    name: "let the name of a function scroll away",
    noticedBy: "fugacity/pressure",
    file: "src/astro/components/varde.css",
    from: "    position: sticky;\n    /* Only the end",
    to: "    /* Only the end",
    browser: DEMO,
  },
  {
    name: "set functions as close together as their own parts",
    noticedBy: "fugacity/P",
    file: "src/astro/components/varde.css",
    from: "    margin-block-start: var(--varde-gap-outside);\n    border: 1px",
    to: "    margin-block-start: 2px;\n    border: 1px",
    browser: DEMO,
  },
  {
    name: "do not say in the sidebar where one is",
    noticedBy: "the menu shows where one is",
    file: "src/starlight/place-sidebar.ts",
    from: "isCurrent: plain(urlOf(one.path)) === here",
    to: "isCurrent: here === null",
    browser: SIDEBAR,
  },
  {
    name: "find a nested class only by its full name",
    noticedBy: "article: Nasa7::SpeciesInput",
    file: "src/astro/outline.ts",
    from: 'return names.slice(heading === "full" ? 1 : 0).join(" ") || null;',
    to: "return names.length > 99 ? heading : null;",
    browser: SEARCH,
  },
];
