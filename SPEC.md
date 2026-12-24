# Spec: C++ documentation tool for Astro

- **Status:** draft 3, updated while checkpoints 0 to 7 were built, and waiting for your review: this version is not approved. Section 16 lists what differs from the draft that you saw. The tool reads C++ itself, through Clang; Doxygen is used only in tests.
- **Name:** `varde`, for the repo, the npm package, the command line and imports. Decided 2026-12-22; nothing is published to npm yet.
- **First user:** [Fugacity](https://github.com/dannylong-math/fugacity). Figures below were measured on commit `5d25e4d`.

## 1. Summary

The tool reads C++ headers and their documentation comments, and turns them into pages inside an Astro website. It uses Clang's library, libclang, to understand the C++, and has its own parser for the comments. **People who use the tool don't need Doxygen.**

Comments keep Doxygen's syntax (`@param`, `@return`, `@ingroup`, `@name` and so on), so existing code works and editors still understand it. In this tool's own tests, Doxygen acts as an independent reference to compare against.

It ships as an Astro integration, so API reference pages and hand-written pages live in one site with one build, one search index and one theme. It also includes a linter and a Claude Code plugin that teaches Claude how to write comments the tool can use well.

## 2. Goals and non-goals

### Goals

1. **Correct.** Every symbol Clang finds in your headers appears on exactly one page, or is hidden by a rule that the build can name. Nothing disappears silently.
2. **Easy to see where one function ends and the next begins.** This is the main complaint about Sphinx with Breathe, so it is a tested requirement (section 9.2).
3. **Modern, article-like design** with colours and fonts as settings.
4. **Good at modern C++:** concepts, `requires` clauses, constrained templates, specialisations, `consteval`, deducing `this`.
5. **Integrated with hand-written pages:** checked links by symbol name, embedded API docs, tested example code, and backlinks.
6. **Live preview:** saving a header updates the open page.
7. **Strict in CI:** a broken link or bad comment fails the build there, and only warns locally. Errors, where the result can't be trusted, stop every build.

### Non-goals for the first version

- Writing our own C++ parser. Clang does that part (section 4.1).
- Supporting every Doxygen command. Section 7.6 lists what is supported; anything else is reported, never silently dropped.
- Languages other than C++.
- Combining several libraries in one site. The data model leaves room for it (section 6.2), but it isn't built.
- Several documentation versions on one site.
- Browsable source pages. Symbols link to the file and line on GitHub instead.
- Class diagrams, call graphs, PDF and man pages.
- Theming beyond the settings in section 9.3.

## 3. Decisions already made

| Topic | Decision |
| --- | --- |
| Reading C++ | libclang for the code, our own parser for comments. Doxygen only as a test reference |
| Foundation | A core with no Astro dependency, Astro components on top, and a thin Starlight adapter for the first site |
| Audience | Your projects first, public npm package later |
| JavaScript tooling | Bun for installing packages and running scripts while developing the tool; Node as the runtime (section 6.4) |
| Pages | One page per class or concept. One page per function family; an untagged function gets its own page, with all its overloads |
| Family marker | Doxygen syntax: both `@name` blocks and sub-groups |
| Visible by default | Documented symbols, undocumented public symbols (marked as such), and protected and private members |
| Hidden by default | Internal namespaces such as `detail` and `impl` |
| Guides | Link by name, embed API docs, include tested examples, show backlinks |
| Style | Article layout with aligned tables and a bounded box per function; colours and fonts configurable |
| Problems | Warnings: listed locally, fail in CI. Errors: stop a build everywhere (section 5) |

Each visibility rule is an option (section 5). Fugacity hides private members, so that its new site can be compared with the current one.

The current site also leaves out undocumented functions, including the 44 pointer overloads. The comparison build hides those too, so that both sites show the same symbols. You can turn them back on afterwards.

## 4. What was tested before writing this

I tested the risky assumptions on Fugacity's headers and small C++23 samples, using Clang 18.1.3, libclang 18.1, Doxygen 1.9.8 and 1.18.0, and a throwaway prototype on Astro 7.5.3 with Starlight 0.43.4.

### 4.1 Choosing how to read C++

| Option | Result on Fugacity | Verdict |
| --- | --- | --- |
| **libclang, called from Node** | All 94 free functions. 182 of 182 concept constraints resolved to the right concept. About 0.6 s in total. | **Chosen** |
| Clang's JSON syntax-tree dump | Same functions, but 375 MB unfiltered or 37 MB filtered, and in a format made for debugging | Useful in tests |
| Clang compiled to WebAssembly, from npm | Nothing to install, but the first run took over a minute | Too slow |
| tree-sitter, a lightweight grammar | 13 parse problems in 18 files, and it can't tell what a name refers to | Rejected |
| Doxygen 1.18.0 | See section 4.2 | Test reference only |
| Our own C++ parser | Not tried. Templates, macros and overloads make this a multi-year job | Rejected |

[MrDocs](https://www.mrdocs.com) is an existing Clang-based documentation generator. I didn't test it. Using it would swap one external program for another, and this tool would still depend on its output format.

### 4.2 Why this is better than Doxygen's XML

| Doxygen 1.18.0 | libclang |
| --- | --- |
| Links 0 of 182 concept constraints on function templates | Resolves all 182 |
| Reports `PengRobinson<N> : BaseCubic<PengRobinson<N>, N>` with `std::dynamic_extent` in place of `N` | Reports it as written |
| Copies the primary template's members into a full specialisation and reuses their ids | Lists only the real members |
| Ids can repeat | Every symbol has a unique, stable identifier (its USR) |

The older Doxygen 1.9.8 in Ubuntu 24.04 also drops `[[nodiscard]]` and comments inside `requires { ... }`.

### 4.3 Reading the comments ourselves

A prototype comment parser of about 40 lines, compared with Doxygen 1.18.0 on Fugacity. The comparison ignores spaces and formatting marks:

| Item | Same text |
| --- | --- |
| Parameter descriptions | 273 of 273 |
| Template parameter descriptions | 18 of 18 |
| Functions' preconditions | 48 of 48 |
| Return descriptions | 49 of 51; the other two contain `\anchor`, which the prototype didn't handle |

Fugacity uses only ten commands: `param`, `tparam`, `return`, `pre`, `ingroup`, `defgroup`, `code`, `endcode`, `anchor` and formulas.

The prototype also showed where libclang isn't enough by itself:

| Finding | Consequence |
| --- | --- |
| Clang loses a comment when a `// NOLINT` line sits between it and the declaration (2 cases in Fugacity) | Attach comments to declarations ourselves, by position |
| Clang loses `///<` after a type alias (2 cases), and comments on macros | Same |
| `@name`, `@{`, `@}` and `@defgroup` comments belong to no declaration | Scan all comments in each file |
| Variable templates such as `ideal_gas_constant` have no proper category in libclang 18 | Recognise them from their tokens; dedicated fixture |
| `[[nodiscard]]` lies just outside the range Clang reports for a function | Read back to the start of the declaration |
| **If an include is missing, Clang silently turns unknown types into `int`** | Any Clang error in your headers is reported, and fails CI |

### 4.4 Family markers

- Wrapping Fugacity's pressure functions in one `@name` block groups all 8 correctly, including the 4 undocumented pointer overloads.
- Doxygen has a trap here: without a blank line after `/// @{`, it merges the first function's comment into the family description. Our parser handles both forms, and the linter recommends the blank line so the comments also work in Doxygen.

### 4.5 Astro

| Finding | Consequence |
| --- | --- |
| A Starlight plugin can add API routes, fill them from a content loader, and have them included in the search index. | The architecture in section 6 works |
| Editing a header updated an existing page in about 0.8 s, and new symbols got a page without a restart. This was measured with Doxygen as the parser. | Live preview is feasible; measure again with libclang |
| Astro 7 [renders Markdown with Sätteri by default](https://docs.astro.build/en/guides/upgrade-to/v7/), not remark/rehype. A small Sätteri plugin resolved `cpp:` links in both `.md` and `.mdx`. | Write a Sätteri plugin, not a remark plugin |
| Astro keeps the HTML of `.md` guides until the guide itself changes, also between builds. Links that are resolved while Markdown is read would go on leading to where a symbol used to be, and a mistake would be reported only once. | The plugin only marks names. A middleware resolves them each time that a page is made |
| Links written as `/api/...` break when the site is served from a subfolder, as on GitHub Pages. | Every generated link goes through one function that adds `base` |

### 4.6 Not tested before writing this

| Question | Now |
| --- | --- |
| libclang 22, the version matching your current Clang | CI runs all tests with 18 and 22 |
| Whether search handles names such as `calc_pressure_dT` well | Browser tests search for them (11.7) |
| Font switching through Starlight | Browser tests run with all three presets |
| Sidebar generation for large APIs | Tested with invented models; a long sidebar gets shorter (7.5) |
| Codebases much larger than Fugacity | **Still open** |

## 5. Using the tool

```js
// astro.config.mjs
import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import { cppDocs } from "varde/starlight";

export default defineConfig({
  site: "https://dannylong-math.github.io",
  base: "/fugacity",
  integrations: [
    starlight({
      title: "Fugacity",
      plugins: [
        cppDocs({
          headers: ["../include/**/*.hpp"],
          docs: ["../docs/api-groups.dox"],  // files with only comments
          exclude: [],                    // patterns that take files out of both
          namespaces: ["fugacity"],          // what to document
          compile: {
            std: "c++23",
            includes: ["../include"],
            defines: ["FUGACITY_DOCUMENTATION"],
          },
          route: "/api",
          repo: "https://github.com/dannylong-math/fugacity",
          ref: "v1.2.0",                    // default: the commit that is checked out
          // repoRoot: "../lib",            // for headers outside git: the folder that corresponds to the root of repo
          include: {
            undocumented: false,            // default is true; off to match the current site
            protected: true,                // default
            private: false,                 // default is true
            internalNamespaces: ["detail", "impl"],
          },
          families: { names: true, groups: "auto" },
          units: { enabled: true, extraSymbols: [] },
          comments: {
            aliases: {},                  // own commands, as Doxygen's ALIASES: { license: "@note See \\1." }
            dollars: false,               // true: $x$ and $$x$$ are formulas in comments too
            images: [],                   // folders in which @image looks for files
            bibliography: [],             // BibTeX files for @cite
            externalRefs: {},             // addresses for ids in @ref that another site has
          },
          math: { macros: {}, guides: true }, // guides: also formulas on hand-written pages
          examples: [],                   // folders in which @snippet looks for files
          lint: { undocumented: false },  // default; true reports public symbols without documentation
          theme: { preset: "article" },
          strict: "ci",                     // "ci" | "always" | "never"
        }),
      ],
    }),
  ],
});
```

The pages also need a content collection, which Astro lets only the site itself define:

```ts
// src/content.config.ts
import { defineCollection } from "astro:content";
import { cppLoader } from "varde/loader";

export const collections = {
  // the site's own collections, and:
  cpp: defineCollection({ loader: cppLoader() }),
};
```

- Links to the source are made for headers that git has, in the repository that the site is in. Generated headers and those of a submodule get none, and are listed. If git fails, there are no such links, and its message is shown. For headers outside git, such as a downloaded release, `repoRoot` names the folder that corresponds to the root of the repository.
- Without Starlight, `varde(options)` from `varde/astro` in `integrations` makes the same pages. `varde(options, { layout: "src/layouts/Api.astro" })` puts them in the site's own layout.
- An error always stops a build: the result can't be trusted. A warning does so in strict mode: in CI by default, always or never. What is left out on purpose, low contrast and missing links to the source are only listed. A broken rule of section 11.4 is an error, and a mistake in this tool.
- In Starlight's sidebar, the API comes last, or where the site's own sidebar has a link to `route`. Pages from comments and topics come first, then the rest by namespace. If there are several namespaces, they are in a group "Namespaces", which is closed when something stands above it.
- A sidebar of the API with more than 100 links is not repeated in every page. Closed groups have only a link there, to a page that lists the same, and a script fills them from one file, `_menu/<hash>.json` below `route`, which the browser keeps while it is open. Without JavaScript, the link stays. The development server, and a site with a `Sidebar` component of its own, have the whole sidebar in each page.
- All options are validated at startup, and an unknown option is an error.
- While `astro dev` runs, a changed header updates the pages. Code with new Clang errors never replaces good pages: they stay, with a notice, until the next good save. Errors that were there at the start don't hold anything back. Changes of `varde.config.mjs` need a restart, and a notice says so.
- **`compile` is new compared with Doxygen.** Clang needs the same include paths and defines as your compiler. Instead of listing them, you can point to CMake's `compile_commands.json`.
- Only the listed namespaces are documented, so standard library, Enzyme and third-party names stay out. `"::"` stands for the global namespace, and so for everything. Macros are in no namespace: one is shown when a documentation comment is about it.
- `exclude` is for headers that are not meant to be read with the others, such as one that undefines macros for all that come after it. When an unknown name is a macro that one of the headers undefines, the error says so. A pattern that takes nothing out is a warning.
- libclang is found automatically from your Clang installation. The `libclang` option or an environment variable overrides that.
- `cppDocs()` adds its Markdown plugin for guides by itself: Astro lets integrations change the settings of its Markdown processor, and Starlight does the same. A site that wants another order adds it by hand, `markdown: { processor: satteri({ mdastPlugins: [cppLinks()] }) }`, and it is then not added twice. With a processor other than Sätteri, only links with `cpp:` work.
- Without Starlight, `varde(options, { guides: { collection, path } })` says which collection has the guides, for the backlinks.

Command line, for use outside a site build:

| Command | Purpose |
| --- | --- |
| `varde doctor` | Check Node, libclang, compile settings and config, and print exact fixes |
| `varde lint [--json] [files]` | Check comments without building a site. With files, report only what is in those |
| `varde dump` | Write the parsed model as JSON, for debugging and tests |

In a terminal, `--help` starts with the logo in large letters, and `doctor` and `lint` with one line that has the name and version. Output that a program reads and the logs of CI never have them, nor do `dump` and `lint --json`. The logo is in `docs/logo`.

The site itself is built with the normal `astro dev` and `astro build`.

## 6. Architecture

### 6.1 Pipeline

```text
headers + compile settings
   -> 1 read code       libclang: symbols, types, references, locations
   -> 2 read comments   every comment in every file -> documentation trees
   -> 3 combine         attach comments, merge redeclarations, apply visibility
   -> 4 organise        families, overload sets, topics, page and URL assignment
   -> 5 link            names in comments and signatures -> symbols
   -> 6 check           lint rules and invariants
   -> model (JSON, versioned)
   -> 7 load            Astro content collection
   -> 8 render          Astro components
```

Only stage 1 touches libclang. It produces plain data straight away, so stages 2 to 6 are pure functions with no files, clock or network. That makes them easy to test, and the same input always gives the same output.

Stage 1 sits behind a small interface with two implementations: libclang in the product, and Doxygen's XML in the tests. Both produce the same model, which is what makes the comparison in section 11.3 possible.

### 6.2 Data model

- **Symbol:** id (Clang's USR), library key, qualified name, kind, access, signature, documentation, source location, attributes.
- **Signature:** a list of tokens (text, symbol link, parameter), not a string.
- **Documentation:** a typed tree (paragraph, list, table, formula, code, note, and so on), never pre-rendered HTML.
- **Using declaration:** part of the class that it is in, with the ids of the members that it names.
- **Page:** kind (class, concept, family, function, topic, namespace, or text for a page from a comment), URL, and the ids it holds.
- **Suppressed symbol:** id and the rule that hid it.

The library key is always the same for now. It is there so that a combined site can be added later without changing every id.

### 6.3 Repository layout

```text
src/clang/        stage 1; the only code that calls libclang
src/core/         stages 2-6; must not import Astro or libclang
src/load/         reads a project from disk: stage 1, then src/core, then the files for @snippet
src/astro/        loader, routes, components, Markdown plugin
src/starlight/    sidebar, search and theme adapter
src/cli/          doctor, lint, dump
claude-plugin/    skill and hook for Claude Code
playground/       small demo site used by browser tests
test/doxygen/     Doxygen XML -> model, for comparison only
test/fixtures/    small headers and their approved results
```

It is one npm package, marked `"private": true` until release. A lint rule enforces the import boundaries, including that nothing in `src` uses `test/doxygen`.

### 6.4 Language and main libraries

TypeScript, because the tool runs inside Astro's own process. It calls libclang's C interface directly, so there is no C++ to compile. [Clang's documentation](https://clang.llvm.org/docs/LibClang.html) describes that interface as relatively stable between releases, unlike its C++ one.

| Need | Choice |
| --- | --- |
| Calling libclang | `koffi`, tested in the prototype |
| Markdown in comments | Sätteri's parser, the same one Astro uses for your guides |
| Doxygen XML, tests only | `fast-xml-parser` in order-preserving mode |
| Validation | Zod, which Astro already uses |
| Math | KaTeX at build time, fonts served locally, invalid TeX is an error |
| Code colours | Shiki for examples; signatures use our own tokens so that links survive |
| Search | Pagefind, through Starlight |
| Following files in the live preview | `chokidar`, which Astro installs anyway |

**Bun and Node.** Bun installs packages and runs scripts while we develop the tool. Node runs the tool, the tests and the site builds, because that is what most Astro users have, Fugacity's CI included.

- In a trial, `bun install` took 1 s where `npm install` took 27 s (one run each).
- The libclang prototype, the Astro build, live preview and a small Vitest test all ran on Bun 1.4.4 and 1.5.0 as well, with the same results. Speed was about the same, because the heavy work is in Clang and Astro.
- [Astro's guide](https://docs.astro.build/en/recipes/bun/) warns that using Bun may reveal rough edges.
- The published package may not use Bun-only features such as `Bun.file`. CI runs the main tests on both, so people can use either.

## 7. Behaviour in detail

### 7.1 Symbol linking

**In code**, Clang already knows what each name refers to, so types, constraints and base classes are linked exactly. For example, Fugacity has functions with a template parameter called `EoS` and also a class called `fugacity::EoS`; Clang doesn't confuse them.

**In comments and guides**, a name is only text, so it is looked up:

1. Look in the enclosing class, then each enclosing namespace, then the global scope.
2. Link only when there is exactly one visible match. **A missing link is better than a wrong one.**
3. Names of the function's own parameters and template parameters are never linked.

Names from `std::` stay as text for now.

- The innermost scope that knows the first part of a name decides, as in C++. That includes base classes and the names of the classes themselves. If what it finds is hidden, there is no link, rather than one to something else further out. Using directives and declarations are not followed.
- Inline namespaces are left out of the names, titles and addresses that the site shows, so `fmt::v12::format` is `fmt::format`, and links survive the next version. Both forms can be written. Where that would give two things the same name, both keep their full names; one that is documented itself, or is in a group, keeps its page. A comment before a macro that opens `fmt` and `v12` together is about `fmt`.
- The name of an overloaded function leads to the section of all its overloads, and `f(int)` or `f() const` to one of them.
- `@ref`, `@see` and `@copydoc` must lead somewhere, or `unresolved-link` reports them. Names in backticks, and names with `::` or `()` in running text, are guesses: they become links when they match and stay as they are when they don't.
- `@ref` looks for a page, section or anchor with that id first, then for a group, and then for a symbol, as Doxygen does. In `@see`, a symbol comes first. An id that several places have leads nowhere, and is reported. On one page only the first of them gets it, which is a `malformed-command`.
- `comments.externalRefs` has regular expressions for ids that another site has, such as `"step_(\\w+)"`, with their addresses. They count only for `@ref` and `@see`, and only when nothing in the project has that name, not even something hidden.
- In comments that are in no namespace, such as those of files and groups, names are looked up in the listed namespaces.

### 7.2 Function families

**Marker A, `@name` block.** Use it when the functions sit together in the header.

```cpp
/// @name Pressure
/// Pressure and its partial derivatives.
/// @{

/// @brief Pressure \f$p = cRT\,(1 + \lambda^{\text{res}}_{0,1})\f$.
/// @ingroup core
template<...> Number calc_pressure(...);

/// @brief Temperature derivative of pressure.
/// @ingroup core
template<...> Number calc_pressure_dT(...);

/// @}
```

**Marker B, sub-group.** Use it when the functions are scattered.

```cpp
/** @defgroup pressure Pressure
 *  Pressure and its partial derivatives.
 *  @ingroup core */

/// @brief Pressure.
/// @ingroup pressure
template<...> Number calc_pressure(...);
```

Rules:

1. A `@name` block outside a class that contains at least one function is a family.
2. A group is a family when it is nested in another group and holds only functions, variables, type aliases or macros. A group with classes, concepts or its own sub-groups stays a topic page. `families.groups` can be `"auto"`, `"off"`, or an explicit list.
3. Inside a class, `@name` makes a section on the class page, not a new page.
4. With no marker, a function gets its own page, shared by all overloads of the same qualified name.
5. If one overload is in a family, all overloads go on that family's page, and the linter mentions it.
6. If both markers apply, `@name` wins, with a warning.

`@ingroup` in the comment of a member is only about that member. In the comment of the `@name` block itself, it is about all members. A member's own `@ingroup` wins from the group of a block around it.

### 7.3 Units

**Recommendation: keep `[unit]` at the end of the description, with a strict grammar.**

```cpp
/// @param T Temperature [K].
/// @param x Mole fractions [-].
/// @return Molar entropy [J/(mol K)].
double T_c;   ///< Critical temperature \f$T_c\f$ [K].
```

The main alternative was a custom `@unit{K}` command. The bracket form is better here for three reasons:

- It reads naturally in the header and in VS Code's hover text. A custom command would show up there as raw markup.
- It needs no Doxygen alias, so the comments still work with any other tool.
- Fugacity already uses it everywhere.

Its weakness is ambiguity, since `[0, 1]` could be an interval. The grammar handles that:

- Only a bracket at the very end counts, with an optional full stop after it.
- It must be `-` or a product of known unit symbols with powers and at most one `/`.
- Anything else stays in the text unchanged. To force that, write it in backticks.
- `units.extraSymbols` adds project-specific units.

A trial version of this grammar accepted all 25 different units in Fugacity's comments and rejected every bracket that wasn't a unit. Units apply to parameters, return values and documented data members, and are displayed as m³ rather than m^3.

### 7.4 URLs and anchors

- Pages: `/api/fugacity/PengRobinson/`, `/api/fugacity/pressure/`.
- A function name is an anchor on its page (`#calc_pressure`). Each overload also has an anchor with a short hash of its parameter types, so reordering overloads doesn't break links.
- Names that differ only in case would collide on macOS and Windows. Collisions are detected without regard to case and resolved with a fixed suffix.
- Who comes first gets the plain name: namespaces, then classes, concepts, functions, families and topics. The others get their kind as a suffix, as in `state-function`, and if needed a hash.
- Operators and specialisations get readable names, such as `operator-eq`. The page title always shows the full C++ name.
- Pages from comments are below `/api/pages/`, by their ids. Sections and anchors keep their ids.
- Topics are below `/api/topics/`, because a group is in no namespace. A family is in the innermost namespace around all its members.

### 7.5 Page contents

**Class:** summary, include line, declaration, description, base classes, public members, then protected and private members in a collapsed section, derived classes, "Operators and friends", specialisations, backlinks, and a link to the source line. "Operators and friends" links to functions that are documented elsewhere but belong to the class: its friends, free operators with a parameter of its type, and functions that name it with `@relates`.

"Inherited members", among the others or in their `@name` block, has the using declarations, such as `using Base::go;`: the name with a link to the member, the declaration, and its own comment or else the summary of the member. `using Base::Base;` says that the constructors are inherited. `using enum E;` is there too, with a link to the enum. Clang can't tell what a name in a base class such as `Base<T>` means, so it is looked up in the template, and there is no link when a specialisation has another member with that name. `@internal` hides a using declaration as it does a member. Without a page for the member, there is no link.

**Concept:** summary, definition with links, the documentation of each requirement, and the list of symbols constrained by it.

**Family or function:** title, the namespace, description, the include line, then one bounded section per function name. Overloads share a section. If only one is documented, it leads and the others are listed as further signatures. When the functions come from several headers, each section or overload has an include line of its own.

**Topic (Doxygen group) and namespace:** description and an index of what they contain. What has no page of its own is a section here, with its include line.

**Page from a comment** (`@page`): its text and, in its place, a list of the pages below it. Its sections are in the contents list, as are those in the comments of classes, namespaces and topics. `@subpage` puts another page below it, and `@ingroup` puts it in a topic.

**First page and sidebar:** the text of `@mainpage`, whose title is that of the first page, then all pages from comments, topics, namespaces, concepts, classes, enums, type aliases, families, functions, constants and macros. An entry without a page of its own leads to its section. A long sidebar leaves out functions, constants and macros first, and a very long first page lists only pages from comments, topics and namespaces.

**References:** when comments cite something, a page `references` below `route` lists the works that are used, sorted by author, with links to them. The first page and the sidebar lead to it.

**Where everything else goes:** each symbol has one place. Members of a class are on its page, and nested classes have pages of their own. A variable, type alias, enum or macro is a section on the page of its family, or else of its first topic, or else of its namespace. Macros without a topic, and whatever else is in no documented namespace, are on a page called "Global scope". Enumerators are in the section of their enum.

**Closing parts of a page:** when a page has several parts with a heading, such as "Classes" and "Functions" on a topic, a reader can close each of them. The boxes of functions and single members can't be closed.

- All parts are open at first, but for protected and private members.
- "Collapse all" at the top leaves only the headings, which on a phone makes a short list of a long page. The button then says "Expand all".
- A link to a heading or to anything below it opens the part that it leads to: from the contents list, the search, another page, the address or with Back.
- The headings stay headings for screen readers, the contents list and the search. A print shows everything.
- Without JavaScript there is no button, but each part can still be closed.
- In the live preview, parts stay open or closed when a save loads the page again. Elsewhere, a page starts anew each time.

### 7.6 Comment syntax

Comments may use `///`, `//!`, `/** */`, `/*! */` and trailing `///<`. Commands may start with `@` or `\`.

| Group | Supported |
| --- | --- |
| Describing | `brief` (`short`), `details`, `param` (with `[in]`, `[out]`, `[in,out]`), `tparam`, `return` (`returns`, `result`), `retval`, `throws` (`throw`, `exception`) |
| Conditions | `pre`, `post`, `invariant` |
| Notes | `note`, `warning`, `attention`, `remark`, `deprecated`, `since`, `todo`, `see` (`sa`), `par`, `author` (`authors`), `date`, `version` |
| Text | `em` (`e`, `a`), `b`, `c`, `p`, `n`, `li` (`arg`), `image html`, `cite` |
| Pages | `mainpage`, `page`, `subpage`, `section`, `subsection`, `subsubsection`, `paragraph`, `subparagraph`, `subsubparagraph`, `tableofcontents` |
| Structure | `relates` (`related`, `relatesalso`, `relatedalso`), `defgroup`, `addtogroup`, `ingroup`, `name`, `{` and `}`, `file`, `namespace`, `anchor`, `ref`, `internal` |
| Code and math | `code`, `snippet`, `verbatim`, `f$`, `f[`, `f{` |
| Reuse | `copydoc`, `copybrief`, `copydetails` |

- `@@`, `@<`, `@>`, `@&`, `@$`, `@#`, `@%` and `@"` stand for the sign after the `@`, and `%Word` for the word, except in code between backticks. In quotation marks, addresses and `<pre>`, the `%` stays. `%a::Box` is no link.
- The first paragraph is the brief description, with or without `@brief`.
- Everything else is ordinary Markdown, read by the same parser as your guides.
- **Aliases:** `comments.aliases` defines commands, as `ALIASES` of Doxygen does. They are replaced before anything else is read, but not in code and formulas, so the text can have commands and blocks. Problems in it are reported where the alias is used. Commas in the braces of another alias belong to that one. One without the right number of texts, that contains itself, or that is more than 100 deep in others, is `malformed-command`.
- **HTML:** the usual tags mean the same as Markdown: headings, paragraphs, lists, `dl`, tables with `colspan`, `rowspan` and `caption`, quotes, links, pictures, styles and code. `div`, `span`, `center` and the like keep only what is in them. No HTML itself reaches a page, so there are no scripts, styles or event attributes, and addresses are checked as those of Markdown. An unknown tag, such as the `<dim>` of a template, is text, and so is a tag without its counterpart, or a part of a table or `dl` that is in none, which is reported unless it is right after a word, as in `Step<dt>`. When several comments on a page name the same place with `id`, only the first gets it, and the others are reported. `script` and `style` are left out with their content.
- **Not shown:** what is only for other formats or in another language, such as `@htmlonly`, `@latexonly`, `@dot`, `@startuml`, `@dotfile` and `@image latex`, is left out, and listed as `left-out`, which never fails.
- **`@image html file "caption" width=300`** shows a picture of the project's folder or `comments.images`, under the same rules as `@snippet`: nothing hidden, and nothing through links out of these folders. The files become part of the site, below `_images`, with their real size in the HTML. The alternative text is the caption, or else the name of the file. Pictures have the light background in both modes, since diagrams are often dark lines on nothing. Web addresses are used as they are.
- **`@cite key`** becomes a number that leads to the page with references. The entries come from `comments.bibliography`, read by a small BibTeX reader of our own.
- KaTeX has no `eqnarray`, so that becomes `darray`. `align` and `gather` in a sentence become `aligned` and `gathered`.
- With `comments.dollars`, `$ ... $` and `$$ ... $$` are formulas. A closing `$` before a digit is a price, one between a space and a word starts something else, as in `$HOME and $PATH`, and `\$` is always a dollar.
- Without it, `$ ... $` is not a formula, as in Doxygen 1.18.0. When it contains TeX commands, or `\{`, which would else open a group, it is shown as written, and reported once as `malformed-command` with the right form.
- `@page id` a second time adds to the page. `@section` and the commands below it need an id, and end the description of a parameter or a note before them. `@tableofcontents` changes nothing: every page has its contents list.
- `@anchor` also counts inside HTML.
- In a file without declarations, a comment before `namespace a {` is about that namespace. As in `@namespace`, what the option `namespaces` has can be left out of its name.
- Text directly after `@{` is about the group when no declaration follows, or another documentation comment comes first. A block may close where the same namespace is opened again.
- An unknown command is shown as written, and reported with its file and line. In CI this is an error. New commands are added when a real project needs them.
- A default value that only another declaration has is added to the signature that is shown, because it counts for that one too, unless it names something that this one calls otherwise.
- When a symbol is declared more than once, all its comments count, in order of precedence: those inside its class or namespace first, then friends and definitions outside it. The first brief description stays the brief, later ones become paragraphs, and the first description of a parameter counts.
- `@internal` hides the rest of its comment, and the symbol too when nothing comes before it, whatever its other comments say. With a template, its specialisations and deduction guides are hidden too. A namespace stays when another comment documents it.
- A comment that opens a file is about the file, also without `@file`, when an `#include` or another documentation comment stands between it and the first declaration. It stays with the declaration when it has something that only a declaration can have, such as `@param` or `@ingroup`; when the other comment only adds to it, as one with nothing but `@return` or `@ingroup` does; and when only a `//` line without an empty line separates the two.
- Comments attach to the next declaration, skipping ordinary `//` lines such as `// NOLINT`. Trailing `///<` attaches to the declaration before it. A comment before the include guard belongs to what follows the guard, as in Doxygen.
- Some macros say nothing to a reader: those without arguments that stand for nothing here or only for `dllexport`, `visibility` and the like, and those for pragmas. They count as comments: a comment before one is about the declaration after it, and signatures leave them out, except as arguments of another macro. What a macro stands for is decided where it is used. A macro for attributes such as `[[nodiscard]]` stays, and so does one with arguments. A comment never belongs to a class or namespace that a macro before it has opened.

## 8. Hand-written pages

| Feature | Syntax | Failure behaviour |
| --- | --- | --- |
| Link | `[Peng-Robinson](cpp:fugacity::PengRobinson)` | Unresolved or ambiguous: reported with file name |
| Automatic link | `` `fugacity::EoS` `` in inline code, fully qualified | Unresolved: stays as code, with a warning |
| Embed | `<CppSymbol name="fugacity::calc_pressure" show={["signature", "params"]} />` | Unresolved: error |
| Example code | `<CppSnippet file="examples/tutorial.cpp" tag="state" />` | Missing file or tag: error |

- Example files mark regions with Doxygen's own `//! [tag]` comments, so the same region also works with `@snippet` in a header comment.
- A name in backticks is a guess. It becomes a link only if it is a full name with `::`, also of a call such as `f::area(x)`, or the name of a documented macro. The warning is only for a name whose beginning is a visible namespace or class; hidden names, `std::`, members that an alias or a base class from another library may have, and anything that is no name are left alone.
- `cpp:` links and embedded names are looked up as in a comment outside any namespace (7.1). `f(void)` is the overload without parameters, because `f()` means the function whatever its parameters are. A name with spaces needs `<…>` around it, and `\` before each `<` and `>` inside: `[x](<cpp:f(Box\<int\>, double)>)`. What Markdown does not take for a link is reported, unless a `\` before one of its brackets shows that it is meant as text. On a page that a server makes, only full names are found, because hidden names are not known there.
- `<CppSymbol>` shows all overloads unless the name has parameter types or `overload={2}` chooses one, in the order of the API page. `show` takes `signature`, `summary`, `description`, `params`, `returns`, `conditions`, `throws` and `source`. Parts that the comment doesn't have are left out, with a warning only when nothing is left to show. An unknown part is an error.
- `<CppSnippet>` shows only files of the project and of the folders in `examples`, and `@snippet` too. It follows no link out of these, and shows nothing whose name or folder starts with a dot, such as `.env`. It reads them during a build, so it can't be on a page that a server makes. It links its first line to the source. A mark that occurs more than twice is a warning: only the first two count.
- Formulas in guides, `$x$` and `$$` around a block, use the same KaTeX and macros as the API pages. `$5 or $10` stays money: a formula doesn't end before a digit, nor after a space unless it starts with one, nor inside of code. What comes after a price is read as if the price were not there. A heading's address and its entry in the contents list have the TeX of its formulas.
- The tool only extracts example code. Compiling and running it is a job for your CMake tests, so the examples shown are the examples tested.
- **Backlinks:** each API page lists the guides that link to it or embed it. They are collected by scanning guide source files before pages render, using the same name resolver. Links in code blocks, drafts and pages that are not built do not count, and a translated guide is listed once.

These features fix a real gap: Fugacity's guides have 17 lines whose class links all go to `/api/` instead of the class.

## 9. Design

### 9.1 Direction

- Article-like: a comfortable reading width, clear titles, equations centred and given space.
- Reference facts in aligned tables: name, description, units. Return value and preconditions are rows in the same table.
- Links look like links. No decorative gradients or cards within cards.
- Light and dark mode, both designed rather than inverted.
- Works at phone width. Long signatures wrap at parameters; nothing makes the whole page scroll sideways.

### 9.2 Required: visible boundaries between functions

1. Every function has its own bordered section with a header bar showing its name.
2. All of its content is inside that section: signatures, description, equations, tables, notes.
3. The gap between two functions is at least twice any gap inside one.
4. The name stays visible at the top while you scroll through a long section.
5. The contents list highlights the current function.
6. Boundaries are also in the HTML, as one labelled `<section>` per function, for screen readers.

### 9.3 Theme settings

```js
theme: {
  preset: "article",              // "article" | "neutral" | "slate"
  colors: {
    light: { accent: "#8c2f1b", background: "#fdfcf8" },
    dark:  { accent: "#e0957f" },
  },
  fonts: {
    prose: "Source Serif 4",
    headings: "Source Serif 4",
    interface: "Inter",
    code: "JetBrains Mono",
  },
  width: "46rem",
}
```

- A preset sets everything; any single value can be overridden.
- **article** is the warm design you approved. **neutral** is the same layout on white. **slate** is cool grey with sans-serif text. This shows that the settings really work.
- Each value becomes a CSS variable, so you can also restyle with a small CSS file.
- Components may not contain literal colours or font names. A lint rule enforces this.
- Font files are served from the site, not from a third party.
- The build warns when a chosen colour pair has contrast below 4.5:1.

## 10. Linter and Claude Code plugin

### 10.1 Lint rules

| Rule | Finds |
| --- | --- |
| `unresolved-link` | A symbol reference that matches nothing, or several things; a key of `@cite` that the bibliography lacks; also an option that names a namespace or group that the headers don't have. A missing one of `namespaces` is an error |
| `param-mismatch` | Documented parameters that don't match the signature |
| `param-missing` | A documented function with undocumented parameters or return value |
| `family-first-member` | No blank line after `@{` and before the comment of a declaration; this tool copes, but Doxygen doesn't |
| `group-unbalanced` | `@{` without `@}`, or the reverse |
| `family-conflict` | Both markers used, or overloads split between families |
| `unit-suspect` | A final bracket that looks like a unit but doesn't parse, such as `[J/molK]` |
| `math-invalid` | TeX that KaTeX can't render |
| `unknown-command` | A command the tool doesn't support, or a typing mistake |
| `orphan-comment` | A documentation comment that belongs to nothing |
| `undocumented` | Public symbols with no documentation; off by default |
| `skipped-code` | Code that the preprocessor skipped and that has documentation comments |
| `missing-snippet` | `@snippet` with a file or region that doesn't exist |
| `missing-image` | `@image html` with a file that doesn't exist or isn't a picture for browsers |
| `left-out` | What readers don't get to see, such as `@htmlonly` and `@dot`. It never fails |
| `malformed-command` | A command without what it needs, such as `@param` without a name, an HTML tag without its counterpart, or a second place with the same name on a page |
| `unhandled-declaration` | A declaration that this tool doesn't know, which is an error. `exclude` can leave its header out |
| `invariant` | A broken rule of section 11.4, which is a mistake in this tool |
| `clang-error` | Any error Clang finds in your headers, because types may then be wrong. Also Clang's warnings about them, as warnings. Not what is wrong inside the body of a function, which varde doesn't show, unless the function is `constexpr` or returns `auto`, or the end of the body can't be found. Also not that something is unused, because its use may be in a body |

A build also reports `low-contrast`, for colours of the theme that are hard to read, and `missing-source`, for headers without a link to the source although `repo` is set. Both never fail.

Every message has a rule name, file, line and suggested fix. `--json` gives the same data to editors and to Claude. `param-mismatch` is our own check because Fugacity had to switch off Doxygen's version, which gave false alarms on constrained functions.

### 10.2 Plugin

```text
claude-plugin/
  .claude-plugin/plugin.json
  skills/cpp-doc-comments/SKILL.md     how to write comments for this tool
  skills/cpp-doc-comments/examples/    good comments, one per kind of symbol
  hooks/hooks.json                     run the linter after a header is edited
```

The skill covers comment structure, both family markers and when to use each, units, math, preconditions, example regions and `cpp:` links. It also tells Claude to change only comments, not to guess units or physical meaning, and to ask when the code doesn't make them clear.

The skill is tested too:

- Every example in it must pass the linter in CI, so it can't drift from the tool.
- **Trial task:** give Claude an undocumented copy of a Fugacity header. The result passes when the linter is clean and Clang's token stream, with comments removed, is unchanged. You judge whether the wording is right.

## 11. Proving it is correct

The main danger is a site that looks fine but is wrong: a missing overload, a dropped precondition, a link to the wrong class. Tests that only compare output with earlier output can't find that, so the plan combines independent checks.

### 11.1 Approved examples

About 35 small headers, each covering one feature: constrained templates, specialisations, nested classes, operators, friends, macros, enums, variable templates, every supported comment command, both family markers, and each trap from section 4. For each, the repo stores the expected model. You or I review an expected result by reading it before it is committed.

### 11.2 Nothing ignored in the code

libclang labels every declaration with a kind. A test requires each kind that appears in the fixtures and in Fugacity to be either handled or listed as "ignored, because...". An unfamiliar kind fails the build instead of vanishing. That is how `ideal_gas_constant` would have been caught.

### 11.3 Comparison with Doxygen

Doxygen 1.18.0 parses both C++ and comments with completely separate code, so agreement is strong evidence. A test converts its XML into our model and compares, for Fugacity and every fixture:

- Names, kinds, access, overload counts and parameters
- The text of every brief, parameter, return value, precondition and note
- Group and family membership
- Every formula and code block

Differences must be fixed or listed with a reason. Section 4.2 gives the first entries: places where Doxygen is wrong. The list is checked both ways, so an entry that no longer applies also fails.

Doxygen's own test suite and documentation can supply extra comment samples later, after checking their licence.

### 11.4 Nothing lost

Checked on every build, not only in tests:

- Each symbol in the documented namespaces is on exactly one page or in the suppressed list. Each using declaration in a class is on the page of that.
- Each documentation comment in your headers is attached to something or reported.
- Joining a signature's tokens gives back the source text, ignoring spaces and what section 7.6 leaves out or adds. It ends where a declaration can end: at its body, its value or the next declarator. That of a macro has its name and parameters.
- The number of formulas rendered equals the number in the visible comments.
- Every word that was read from a visible comment is in the finished documentation, and from there in the final HTML. That reading loses none is a randomised test (11.5). Units and formulas are compared separately, because their form changes.
- Every internal link and anchor in the final HTML exists, both at `/` and under a subfolder.
- So does every link that is written in a guide, except to addresses outside `base`, redirects and pages that a server makes. Links in the front matter of a Starlight page, such as buttons, count too. An address that only lacks `base` is reported, but not `/` itself. What a layout or a component adds is not checked, except links to API pages.
- Each guide that mentions a symbol is listed on its page.
- With Starlight's search, its index has all API pages. A page with formulas loads the styles of KaTeX, unless they are MathML.
- The pages report back what they find. If they are made in another process, that gets lost, so the build stops. Astro's `experimental.parallelPrerender` works: varde gives its workers the model through shared memory, and they send back what they find. Cloudflare's adapter needs `prerenderEnvironment: "node"`.

### 11.5 Randomised tests

`fast-check` generates cases for: unique URLs for any set of names, unit parsing, scope lookup, and comments. Any random text must be parsed without crashing and without losing words. Failing seeds are saved as permanent tests.

### 11.6 Testing the tests

A script introduces known faults one at a time, such as dropping an overload, attaching a comment to the wrong function, pointing a link at the wrong class, deleting a precondition or removing a function's border. Each fault must make a test fail. If one doesn't, the missing test gets written.

### 11.7 In a real browser

Playwright runs the demo site and a Fugacity build at phone, laptop and wide sizes, in light and dark mode, with each preset:

- Function sections don't overlap and meet the spacing rule in section 9.2.
- No sideways scrolling, no console errors, no failed requests.
- Searching `calc_pressure`, `PengRobinson` and `calc_pressure_dT` puts the right page first.
- Accessibility checks with axe, plus keyboard navigation.
- Parts of a page can be closed and opened, with a finger, the keyboard and without JavaScript, and links into closed parts open them.
- Screenshots compared with approved ones.
- Editing a header updates the open page within 2 seconds. A computer that needs more than one second to read Fugacity gets twice that time.

### 11.8 Fugacity acceptance figures

From commit `5d25e4d`, counted in the model before visibility rules hide anything. Clang and Doxygen agree on the function and concept counts:

| Item | Expected |
| --- | --- |
| Classes and structs | 17 (11 + 6) |
| Concepts | 3 |
| Topic groups | 3 |
| Free functions | 94, with 49 distinct names |
| Property families once tagged | 11, with 4 function names each |
| Functions outside those families | 5 names, one page each |
| Concept constraints on function templates linked | 182 of 182 |
| Parameter descriptions on documented functions | 273 |
| Clang errors | 0 |
| Names from `detail` or Enzyme | 0 |

## 12. Unit tests and tooling

### 12.1 Unit tests

- **Runner:** Vitest, with tests next to the code. Most tests cover the pure stages 2 to 6 and need neither Clang, Doxygen nor a browser, so they should run in a few seconds.
- **Components:** rendered to HTML with Astro's container API, then checked by structure rather than by comparing whole strings.
- **Loader:** run against a fake Astro store, including a parsing failure halfway through. The old pages must stay in place.
- **Method:** for each feature, write the fixture and expected model first, see the test fail, then implement.
- **Coverage:** 100% of lines and branches for `src/core` and `src/clang`, in line with Fugacity's rule. No fixed number for components, where browser tests matter more.

| Level | Runs | When |
| --- | --- | --- |
| Unit, randomised | Vitest | On every save and commit |
| Real libclang, and comparison with Doxygen | Vitest with the real programs | Before each commit to `main`, and in CI |
| Browser | Playwright | Before each checkpoint, and in CI |
| Introduced faults | Script | At each checkpoint, and weekly in CI |

### 12.2 What you need to install

I haven't been able to see which versions your own system has, so please run the check commands.

| Tool | Needed for | Check |
| --- | --- | --- |
| Node.js 24 | Everything. Astro 7.5.3 needs at least 22.23.4 | `node --version` |
| Bun 1.4.4 or newer | Developing this tool only | `bun --version` |
| Clang 18 or newer, with libclang | Everything | see below |
| Doxygen 1.18.0 | **Developing this tool only**, for the comparison test | `doxygen --version` |
| Playwright's Chromium | Developing this tool only | installed by the command below |

On Ubuntu 26.04, Clang and libclang come from Ubuntu's own packages:

```sh
sudo apt install clang-22 libclang1-22
```

Ubuntu 26.04's Node package is 22.22.1, which is too old for Astro 7.5.3, so Node comes from [nvm](https://github.com/nvm-sh/nvm):

```sh
nvm install 24
nvm alias default 24
npm install -g bun
```

For the comparison test, install Doxygen for your user, without touching the system package:

```sh
mkdir -p ~/.local/opt && cd ~/.local/opt
curl -LO https://github.com/doxygen/doxygen/releases/download/Release_1_18_0/doxygen-1.18.0.linux.bin.tar.gz
echo "14fa81bdc34171edb5f1f02b1d60e74802f0439b77fa44e592565d517d72df90  doxygen-1.18.0.linux.bin.tar.gz" | sha256sum -c
tar xzf doxygen-1.18.0.linux.bin.tar.gz
```

I computed that checksum from my own download of the official release. It confirms that you have the same file I tested, not that Doxygen's authors signed it. The tests look for this copy by path, so Fugacity's current docs build keeps using your system Doxygen.

Once the project exists: `bun install`, then `bunx playwright install --with-deps chromium`. The second command asks for your password to install system libraries.

### 12.3 Tools that help Claude work accurately

- **A `CLAUDE.md` in this repo** with the commands, the import boundaries, and the rule that expected results are never regenerated just to make a test pass.
- **Playwright**, so that Claude looks at real pages instead of guessing from CSS.
- **Astro's documentation MCP server.** Astro 7 is newer than most examples online, and older advice about remark plugins is now wrong. Add it with `claude mcp add --transport http astro-docs-mcp https://mcp.docs.astro.build/mcp` ([Astro's guide](https://docs.astro.build/en/guides/build-with-ai/)).
- **`varde dump`**, to inspect the model directly when a page is wrong.
- **Type checking and linting** (`tsc`, `astro check`, ESLint) in one `bun run check` command.
- **A pinned copy of Fugacity** fetched by a script, so tests don't change when Fugacity does.

## 13. Checkpoints

Each checkpoint ends with a commit, passing automated checks, and something for you to look at. Work stops there until you approve it.

| # | Result | Automated exit test | You check |
| --- | --- | --- | --- |
| 0 | Repo, CI, `doctor`, demo site skeleton, libclang loading from Node | CI passes on a clean machine with Clang 18 and 22, and on Node and Bun | `doctor` finds libclang on your computer |
| 1 | Reading code: every Fugacity symbol, with signatures and links | Counts in 11.8; 182 of 182 constraints; agrees with Doxygen on symbols | Read the dump for `EoS` and `calc_pressure` against the headers |
| 2 | Reading comments: commands, Markdown, math, units, groups, families | Agrees with Doxygen on comment text; random-input tests | The list of accepted differences, and the proposed pages and URLs |
| 3 | First real pages: `PengRobinson`, `EquationOfState`, Pressure | Browser checks on those pages | **Design review.** Changes are cheapest here |
| 4 | Whole Fugacity reference, sidebar, search, all presets | Link check at `/` and in a subfolder; search and accessibility tests | Find five things by browsing and five by searching |
| 5 | Guides: links, embeds, examples, backlinks | Broken versions of each fail with file and line | Convert one Fugacity guide |
| 6 | Live preview | Edit, add, rename and delete a symbol; broken code keeps the last good page | Use it for a normal editing session |
| 7 | Linter, CI strictness, Claude Code plugin | One bad fixture per rule; skill examples lint clean | Try the plugin on a real header |
| 8 | Fugacity switched over, on a branch | Old URLs redirect; figures in 11.8; its existing docs checks pass or are replaced | Compare the old and new sites side by side, built from the same commit and showing the same symbols. Then merge yourself |
| 9 | Public release (later) | Installs in an empty project; a second C++ library builds | Name, licence, README |

**Decision point after checkpoint 2.** If the comment parser turns out much harder than the prototype suggests, the test-only Doxygen reader can become a temporary second source without changing anything from checkpoint 3 on.

Checkpoint 3 comes before the full reference on purpose: a wrong design found there affects three pages.

Checkpoint 8 also needs changes to Fugacity's `AGENTS.md`, CMake target, dependency pins and docs workflow. Its rules require your approval for those, and leave pushing to you.

## 14. Pitfalls

| Pitfall | Prevention |
| --- | --- |
| **Clang can't find an include and guesses `int`** | Any Clang error is reported, and fails CI |
| **Rebuilding all of Doxygen by accident** | Fixed command list in 7.6; additions need a real use |
| **A comment attached to the wrong declaration** | Our own attachment rules, tested against Doxygen |
| Clang versions behave differently | CI runs the oldest and newest supported versions; libclang's own headers are always taken from the same installation |
| libclang is native code, so a mistake can crash Node | All calls in one small module; data copied out at once; memory released in one place |
| Code hidden by `#ifdef` isn't documented | Documented defines in `compile`; the linter lists skipped blocks that contain doc comments |
| **Astro and Starlight change quickly** (Starlight is still 0.x) | Exact pins; all Starlight code in one folder; no Astro in `core` |
| **Astro 7 removes spaces between inline elements** by default, which would corrupt signatures | Signature text is checked in the final HTML, not only in the model |
| Following old examples that use remark plugins | Noted in `CLAUDE.md`; Sätteri plugin only |
| A confident link to the wrong symbol | Clang's own references in code; only unique matches in comments; tests with deliberate name clashes |
| `@snippet` or `@code` directly after `@return` becomes part of the return text | Fixture; explained in the skill |
| Saving mid-edit gives Clang broken code | Keep the last good model, show the error, retry on the next save |
| Several quick saves start overlapping runs | Wait briefly, then run one at a time |
| Private symbols leak through links, search or the sidebar | Hidden names are searched for in the whole output |
| Approved results updated without being read | Updating needs a separate command and its own commit |
| `bun test` starts Bun's own test runner, not ours | Tests always run through `bun run test`; noted in `CLAUDE.md` |
| Raw HTML in comments, once other people use the tool | Off by default |
| Building too much before seeing it | Design review at checkpoint 3 |

## 15. Open decisions

1. **Name.** Decided: `varde`. Check that it is still free on npm before checkpoint 9.
2. **Standard library links.** Useful, but not planned until after checkpoint 8.
3. **How public users get libclang.** Requiring Clang is fine for you. For the public release, the tool could offer a ready-made libclang (about 60 MB) as an optional download. Decide at checkpoint 9.

## 16. Changes made during implementation

For your approval. Each line is something that differs from the draft you saw, was weakened, or was decided without being specified there.

| Section | Change |
| --- | --- |
| 2, 3, 5 | Errors stop a build locally too; the draft said that problems only warn there |
| 4.5, 8 | Guides keep marks, and a middleware makes links of them, because Astro keeps the HTML of guides between builds |
| 5, 7.6 | New options for existing libraries: `comments.aliases`, `comments.dollars`, `comments.images` and `comments.bibliography`. By default, they change nothing |
| 5 | The site has to add the collection `cpp` to `src/content.config.ts` itself |
| 5 | New options: `ref`, `repoRoot`, `examples`, `lint.undocumented` and `math.guides`. Without Starlight, also `layout` and `guides` |
| 5 | `cppLinks()` is added automatically. With other Markdown processors than Sätteri only `cpp:` links work, not names in backticks or formulas |
| 5 | Generated headers and those of submodules get no link to the source. When git fails, no header gets one |
| 5 | For an installation as a link, varde changes two settings of Vite for the entire site: `@astrojs/starlight` is loaded only once, and the development server may also send files from the folders of varde, its fonts and KaTeX |
| 5 | Starlight's search gets the characters of operators, so that it can tell `operator+` from `operator-`. This counts for the entire site, unless it sets `includeCharacters` itself |
| 5 | Without Starlight, varde has no menu and no search |
| 5 | `exclude` takes files out of `headers` and `docs` |
| 5, 7.1 | `comments.externalRefs` leads ids that the project doesn't have to another site |
| 5, 10.1 | These warnings never fail, in CI either: `left-out`, `low-contrast` and `missing-source` |
| 5 | A namespace in `namespaces` that the headers don't have is an error |
| 5 | Clang errors that are there when `astro dev` starts don't hold pages back; only new ones do |
| 5 | A change of `varde.config.mjs` needs a restart of `astro dev` |
| 6.4 | `chokidar` is one more dependency |
| 6 | All headers are read together, in two passes. If one without an include guard causes errors that way, it is left to the header that includes it. If that loses a declaration or an error, or causes a new error, each header is read by itself instead, which is slow for a big library |
| 7.1 | The rules of name lookup in comments: the innermost scope decides, a hidden name gives no link, and using directives are not followed |
| 7.1 | Inline namespaces are left out of names and addresses. Both forms can be written |
| 7.1, 8 | A documented macro in backticks becomes a link, although it has no `::` |
| 7.1 | `@ref` finds a page, section or anchor before a group, and a group before a symbol. Before, several matches gave no link |
| 7.1, 10.1 | Of several places with the same id on one page, only the first gets it, with a warning. Before, that stopped the build as a mistake in varde |
| 7.2 | A member's own `@ingroup` wins from the group of a block around it |
| 7.4 | Who gets the plain address when two names clash, and topics below `/api/topics/` |
| 7.5 | One place for each variable, alias, enum and macro; the page "Global scope"; "Operators and friends"; include lines on function pages |
| 7.5 | **Not everything is always listed.** Above 300 entries, the sidebar leaves out functions, constants and macros, and then everything but pages from comments, topics and namespaces. Above 500, the first page lists only those |
| 5 | **Weaker without JavaScript:** what is in the closed groups of a long sidebar comes from one file for all pages. Without JavaScript, each of them has only a link to a page that lists the same |
| 7.4, 7.5, 7.6 | Pages from comments, with sections. The text and title of `@mainpage` are on the first page |
| 7.5 | Using declarations in classes are listed as "Inherited members". They are no pages or symbols of their own, so the search finds them only on the page of the class |
| 7.5 | A page with references, if comments cite any |
| 7.6 | HTML in comments has a meaning, instead of being shown as text. Known tags are translated, and never passed on |
| 7.6 | More of Doxygen's commands, and its other names such as `@returns` and `@sa`. `@author`, `@date` and `@version` are shown as paragraphs with a title |
| 7.6 | Diagrams (`@dot`, `@startuml`) and text for other formats (`@htmlonly`) are not shown, only listed |
| 7.5 | At your wish, the parts of a page can be closed, one by one or all at once. A closed part leaves less room below it, also where only private members are closed |
| 7.6 | An opening comment is about the file also without `@file` |
| 7.6 | All comments of a symbol that is declared more than once count; `@internal` can hide a symbol; `$…$` is not a formula in a comment, unless `comments.dollars` is set |
| 7.6 | Macros that say nothing to a reader are left out of signatures, and a default value that only another declaration has is shown |
| 8 | Backlinks leave out drafts, and what is in code blocks. A guide in several languages is listed once |
| 8 | What looks like a `cpp:` link, but is none in Markdown, is a warning. On a page that a server makes, only full names become links |
| 8 | Unresolved names in backticks warn only if their beginning is a visible namespace or class |
| 8 | `<CppSnippet>` shows only files of the project and of `examples`, and works only while a site is built. Examples are never read through links out of these folders, nor from hidden files |
| 10.1 | New rules: `skipped-code`, `missing-snippet`, `missing-image`, `left-out`, `malformed-command`, `unhandled-declaration`, `invariant`, `low-contrast` and `missing-source` |
| 10.1 | `varde lint <file>` counts the errors in other files, and still succeeds |
| 10.1 | **Weaker:** Clang skips the bodies of functions, which takes a quarter off the time for reading. Errors in them are no longer reported, and neither are links to names that stand only in them, nor Clang's warnings that something is unused. Where the end of a body can't be found without Clang, as when a bracket is missing or comes out of a macro, all headers are read again with the bodies. So the live preview shows the new pages in spite of a mistake inside a body, because nothing on them depends on it |
| 11.4 | **Weaker:** the build no longer proves that every word of every visible comment is in the HTML, only every word that varde has *read* from it. That reading loses none is tested with random comments, but not checked for your headers |
| 11.4 | **Weaker:** signatures may differ from the source in what 7.6 leaves out or adds. In return, their ends are checked, and the complete signatures in the HTML |
| 11.4 | New checks that can stop a build: links in guides, backlinks, the search index, and styles for formulas |
| 11.4 | **All pages have to be made in Astro's own process.** Else the build stops, as with Cloudflare's adapter unless it has `prerenderEnvironment: "node"` |
| 11.4 | Links that a layout or component adds are not checked, except those to API pages |
| 11.6 | The weekly run of introduced faults works only from `main`, so not before these branches are merged |
| 11.7 | **Weaker:** an edit may take longer than 2 seconds on a slow or busy computer: up to twice the time for reading Fugacity. The best of five tries counts |
| 11.7 | The accessibility checks leave out what Starlight makes: its search button, and tables and code blocks in guides |
| 11.7 | Screenshots are not compared with approved ones yet, because the design awaits your approval |
| 13 | At your wish, work went on past each checkpoint without stopping, the design review included |
| 14 | varde is developed with exact versions of Astro and Starlight, but accepts later patches of them (`~7.5.3`, `~0.43.4`), so that a site can take their fixes |
