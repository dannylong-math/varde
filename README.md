<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo/banner-dark.svg">
    <img alt="varde" src="docs/logo/banner-light.svg" width="640">
  </picture>
</h1>

[![Coverage](https://codecov.io/gh/dannylong-math/varde/branch/main/graph/badge.svg)](https://codecov.io/gh/dannylong-math/varde)

varde makes a website from the documentation comments in C++ headers. It is an integration for
[Astro](https://astro.build), so API reference and hand-written guides share one site, one search and one theme, with
[Starlight](https://starlight.astro.build) or without. Comments keep Doxygen's syntax, but Doxygen itself is not needed: varde
reads the C++ with Clang.

**Status: early development.** varde is not on npm, and its design is not final. [SPEC.md](SPEC.md) has the plan.

- [Install](#install)
- [A complete example](#a-complete-example)
- [Options](#options)
- [What a site shows](#what-a-site-shows)
- [Comments](#comments)
- [Hand-written pages](#hand-written-pages)
- [Live preview](#live-preview)
- [Checking comments](#checking-comments)
- [Claude Code plugin](#claude-code-plugin)
- [Development](#development)

## Install

A website with varde needs:

- Node.js 22.23.4 or newer
- Clang 18 or newer with libclang; on Ubuntu 26.04: `sudo apt install clang-22 libclang1-22`
- Astro 7.5 and, if you use it, Starlight 0.43

Build the package once. This needs [Bun](https://bun.sh) 1.4.4 or newer:

```sh
git clone https://github.com/dannylong-math/varde.git
cd varde
bun install
bun run build
npm pack            # writes varde-0.0.0.tgz
```

Then install that file in the folder of your website, as in the example below. `npm install /path/to/varde` also works. It makes a
link, so that each `bun run build` takes effect at once, but the two folders must share more of their path than `/`: Astro can't
read a component in `/opt/varde` for a site in `/home`.

## A complete example

A small library, and its website in a folder next to it:

```text
include/tank.hpp
website/            the Astro project
```

`include/tank.hpp`:

```cpp
#pragma once

/// Tanks and what is in them.
namespace tank {

/// @brief An upright cylinder.
/// @tparam T Number type.
template <typename T>
struct Tank {
  T radius;  ///< Radius [m].
  T height;  ///< Height [m].
};

/// @brief Volume of a full tank, \f$V = \pi r^2 h\f$.
/// @param tank The tank.
/// @return Volume [m^3].
template <typename T>
T volume(const Tank<T>& tank);

/// @brief Volume of the liquid in a tank.
/// @param tank The tank.
/// @param level Height of the liquid [m].
/// @return Volume [m^3].
/// @pre `level <= tank.height`
template <typename T>
T volume(const Tank<T>& tank, T level);

}  // namespace tank
```

`website/varde.config.mjs` has the options, which both the website and the `varde` command read:

```js
import { defineConfig } from "varde";

export default defineConfig({
  headers: ["../include/**/*.hpp"],
  namespaces: ["tank"],
  compile: { includes: ["../include"] },
});
```

### With Starlight

In `website/`:

```sh
npm init -y
npm install astro@~7.5.3 @astrojs/starlight@~0.43.4 /path/to/varde-0.0.0.tgz
```

`website/astro.config.mjs`:

```js
import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";
import { cppDocs } from "varde/starlight";
import options from "./varde.config.mjs";

export default defineConfig({
  integrations: [starlight({ title: "Tank", plugins: [cppDocs(options)] })],
});
```

`website/src/content.config.ts`:

```ts
import { docsLoader } from "@astrojs/starlight/loaders";
import { docsSchema } from "@astrojs/starlight/schema";
import { defineCollection } from "astro:content";
import { cppLoader } from "varde/loader";

export const collections = {
  docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
  cpp: defineCollection({ loader: cppLoader() }), // the name has to be `cpp`
};
```

`website/src/content/docs/index.md`, a first guide:

```md
---
title: Tank
---

A `tank::Tank` holds up to $\pi r^2 h$.
[One function](<cpp:tank::volume(const Tank\<T\>&, T)>) tells how much is in it.
```

### Without Starlight

In `website/`:

```sh
npm init -y
npm install astro@~7.5.3 /path/to/varde-0.0.0.tgz
```

`website/astro.config.mjs`:

```js
import { defineConfig } from "astro/config";
import { varde } from "varde/astro";
import options from "./varde.config.mjs";

export default defineConfig({ integrations: [varde(options)] });
```

`website/src/content.config.ts`:

```ts
import { defineCollection } from "astro:content";
import { cppLoader } from "varde/loader";

export const collections = {
  cpp: defineCollection({ loader: cppLoader() }), // the name has to be `cpp`
};
```

`varde(options, { layout: "src/layouts/Api.astro" })` puts the API pages in a layout of yours, which gets `title`, `isName`,
`headings` and `indexUrl`. The menu and the search are then up to you.

### Look at it

```sh
npx --no -- varde doctor   # checks Node, libclang and the options, and says how to fix what is wrong
npx astro dev              # then open http://localhost:4321/api/
npx astro build            # writes the site to dist/
```

## Options

**Relative paths start at the folder of the config file**, which is also that of `astro.config.mjs`. A mistake in an option is
reported when Astro starts.

| Option | Default | Meaning |
| --- | --- | --- |
| `headers` | required | The headers to document, as glob patterns |
| `namespaces` | required | What to document, with everything inside. `"::"` stands for everything |
| `docs` | `[]` | Glob patterns of files with only documentation comments, such as a `groups.dox` with your `@defgroup`s. Not for guides |
| `exclude` | `[]` | Glob patterns of files to leave out of `headers` and `docs`, such as a header that undefines macros for all that are read after it |
| `examples` | `[]` | Folders outside the project in which `@snippet` and `<CppSnippet>` find files |
| `compile.includes` | `[]` | Folders in which Clang looks for `#include`s |
| `compile.defines` | `[]` | Macros, as `NAME` or `NAME=value` |
| `compile.std` | that of `compileCommands`, or `c++23` | The C++ standard |
| `compile.arguments` | `[]` | Other arguments for Clang |
| `compile.compileCommands` | none | CMake's `compile_commands.json`, instead of the above or besides them |
| `route` | `"/api"` | Where the API pages are, below Astro's `base` |
| `repo` | none | Address of the repository, such as `https://github.com/me/tank`, for links to the source |
| `ref` | the commit that is checked out | Branch, tag or commit that these links lead to |
| `repoRoot` | the folder with `.git` | The folder that corresponds to the root of `repo`, for headers outside git, such as a downloaded release. Needs `ref` |
| `include.undocumented` | `true` | Show public symbols without a comment, marked as such |
| `include.protected` | `true` | Show protected members |
| `include.private` | `true` | Show private members |
| `include.internalNamespaces` | `["detail", "impl"]` | Namespaces to hide, at any depth |
| `families.names` | `true` | Give each `@name` block outside a class one page |
| `families.groups` | `"auto"` | Which Doxygen groups get one page for all their functions: by the rules in [SPEC.md, section 7.2](SPEC.md), `"off"`, or a list of ids |
| `units.enabled` | `true` | Read `[m/s]` at the end of a description as a unit |
| `units.extraSymbols` | `[]` | More unit symbols |
| `comments.aliases` | `{}` | Commands of your own, as with Doxygen's `ALIASES`: `{ license: "@note See the license of \\1." }` is used as `@license{MIT}`. `\\1` to `\\9` are the texts in the braces, between commas |
| `comments.dollars` | `false` | Also read `$x$` in comments as a formula, and `$$x$$` as one on a line of its own |
| `comments.images` | `[]` | Folders outside the project's own in which `@image html` finds pictures |
| `comments.bibliography` | `[]` | The BibTeX file, or a list of them, for `@cite`. What is cited gets a page with references |
| `math.macros` | `{}` | KaTeX macros, such as `{ "\\R": "\\mathbb{R}" }` |
| `math.guides` | `true` | Show `$x$` and `$$` in guides as formulas. With `false` they stay text, unless the site has a plugin of its own, which must also load the styles of KaTeX |
| `comments.externalRefs` | `{}` | Where `@ref` leads for ids that another site has, by regular expressions for the whole id: `{ "step_(\\w+)": "https://example.org/step_\\1.html" }`. Ids that the project has come first |
| `lint.undocumented` | `false` | Report public symbols without a comment |
| `theme.preset` | `"article"` | `"article"`, `"neutral"` or `"slate"` |
| `theme.colors.light`, `theme.colors.dark` | from the preset | `accent`, `background` and `text`, as CSS colours |
| `theme.fonts` | from the preset | `prose`, `headings`, `interface` and `code`: names of fonts. One that varde does not bring has to be installed from [Fontsource](https://fontsource.org) |
| `theme.width` | from the preset | Reading width, such as `"46rem"` |
| `strict` | `"ci"` | When warnings stop a build: only in CI, `"always"` or `"never"` |
| `libclang` | `VARDE_LIBCLANG`, or the newest one found | The library file, or the folder of LLVM |

### Strict in CI

Errors, such as code that Clang can't read, always stop a build. Warnings, such as an unknown command or a link that leads nowhere,
stop it only where the environment variable `CI` is set. **With existing headers, expect the first build in CI to fail for that
reason.** `CI=true npx --no -- varde lint` shows beforehand what fails. Fix that, or set `strict: "never"` until you have.
Using declarations, what is left out on purpose (`left-out`), low contrast and missing links to the source never stop anything.

## What a site shows

- Each class, concept and function has a page, and overloads share one. Enums, constants, type aliases and macros are on the page of
  their namespace or group.
- **Hidden by default:** the namespaces `detail` and `impl`, everything outside `namespaces`, anything with `@internal`, and macros
  without a comment. Private members are **shown** by default, but folded.
- **The theme is for the entire site:** with Starlight, varde sets fonts and colours of your guides too, so that all pages match.
  Change them with `theme`, or with a style sheet in Starlight's `customCss`. Without Starlight, pages of yours that
  `import "virtual:varde/theme"` get the fonts, the colours as CSS variables, and the styles for formulas.
- **Several cores:** for a library with thousands of pages, `experimental: { parallelPrerender: { workers: 4 } }` in Astro's
  configuration makes them faster. Each worker needs memory for the entire library, so `true`, which starts one for almost every core, is
  rarely better. For a small library it is slower.
- **Large libraries:** a sidebar with more than 100 links is not repeated in every page. What is in its closed groups comes from one
  small file, with JavaScript; without it, each has a link to a page that lists the same. A site with a `Sidebar` component of its own
  keeps that, with the whole sidebar in each page. List other Starlight plugins that bring one before varde.

## Comments

Comments use `///`, `//!`, `/** */`, `/*! */` or a trailing `///<`, and commands start with `@` or `\`. The text is Markdown, and its first
paragraph is the summary.

| For | Commands |
| --- | --- |
| Describing | `brief`, `details`, `param`, `tparam`, `return`, `retval`, `throws` |
| Conditions | `pre`, `post`, `invariant` |
| Notes | `note`, `warning`, `attention`, `remark`, `deprecated`, `since`, `todo`, `see`, `par` |
| Pages | `mainpage`, `page`, `subpage`, `section`, `subsection`, `subsubsection`, `paragraph`, `subparagraph`, `subsubparagraph`, `tableofcontents` |
| Order | `defgroup`, `addtogroup`, `ingroup`, `name`, `{`, `}`, `file`, `namespace`, `anchor`, `ref`, `internal` |
| Code and formulas | `code`, `snippet`, `verbatim`, `c`, `p`, `f$`, `f[`, `f{` |
| Reuse | `copydoc`, `copybrief`, `copydetails` |

Any other command is reported and shown as it is written. [SPEC.md, section 7.6](SPEC.md) has the details.

## Hand-written pages

Guides in Markdown and MDX can use what the headers say. [This one](playground/src/content/docs/harvest.mdx) has an
example of everything.

| Write | To get |
| --- | --- |
| `` `tank::Tank` `` | A link, if this is the full name of something, or the name of a documented macro |
| `[a tank](cpp:tank::Tank)` | A link with your own text |
| `[the level](<cpp:tank::volume(const Tank\<T\>&, T)>)` | A link to one of several overloads. The name needs `<…>` around it because of its spaces, and `\` before each `<` and `>` inside. `f(void)` is the overload without parameters, and `f()` means all |
| `$h^2$`, or `$$` around a block | A formula, with the macros of `math.macros` |
| `<CppSymbol name="tank::volume" overload={2} show={["signature", "params"]} />` | That part of the API page. Without `overload`, all overloads; without `show`, everything |
| `<CppSnippet file="examples/fill.cpp" tag="fill" />` | The lines of that file between two lines `//! [fill]`. Without `tag`, the whole file |

- The components are for `.mdx`: `import { CppSnippet, CppSymbol } from "varde/components";`.
- `show` takes `signature`, `summary`, `description`, `params`, `returns`, `conditions`, `throws` and `source`.
- Files are looked for in the project's folder, and then in those of the option `examples`.
- A name, file or part that doesn't exist is reported with its line in the guide, and so are links between guides that lead
  nowhere. For a name in backticks that is right all the same, write `<code>tank::Gone</code>`.
- Each API page lists the guides that mention it. Without Starlight, `varde(options, { guides: { collection: "guides", path: "guides" } })`
  says where they are.
- On a page that a server makes, only full names such as `tank::Tank` become links, and `<CppSnippet>` doesn't work.
- varde adds its Markdown plugin itself. To choose its place among others, put `cppLinks()` from `varde/starlight` or
  `varde/astro` into `mdastPlugins` of `satteri()`. With another Markdown processor only `cpp:` links work.
- Pages have to be made in Astro's own process, where varde checks them. So with Cloudflare's adapter you need
  `cloudflare({ prerenderEnvironment: "node" })`.

## Live preview

While `astro dev` runs, saving a header updates the pages that are open, sidebar and index included, and they stay
where they were scrolled to. With Fugacity's 18 headers that took 1.3 to 1.7 seconds when we measured it,
most of it for Clang. A busy computer needs longer.

- **What counts as a change:** the files that `headers` and `docs` match, also new, renamed and deleted ones, the
  headers that they include, example files for `@snippet` and `<CppSnippet>`, and `compile_commands.json`. Other files
  beside the headers, such as those in a build folder, are not followed.
- **Saving again and again** without a pause postpones an update, but for three seconds and the time for reading at
  most.
- **Broken code** gives an incomplete picture, so it does not replace the pages. A notice in the corner of each page
  and the terminal show the errors, and both the notice and the old pages go with the next good save.
- **Errors that were there at the start** don't matter: the pages are shown as well as they can be, and only an error
  that is new holds changes back. To see the pages in spite of one, start the server again.
- **Other options** in `varde.config.mjs` need a restart of `astro dev`, and the notice says so. Astro restarts by
  itself for `astro.config.mjs`.

The headers are read in a process of their own, so that the server keeps answering, and survives if libclang crashes.

## Checking comments

`varde lint` checks the documentation comments without building a site. Run it in the folder with `varde.config.mjs`, or
name that file with `--config`:

```sh
npx --no -- varde lint                       # everything
npx --no -- varde lint ../include/shop.hpp   # reports only this file, but reads all, so that links work
npx --no -- varde lint --json                # for programs
```

```text
../include/shop.hpp:4:5  warning  unknown-command
    Unknown command @parm
    Fix: Write @param

1 warning found.
```

[SPEC.md, section 10.1](SPEC.md) lists the rules. `undocumented` is off unless the config has `lint: { undocumented: true }`.

`--no` keeps npx from downloading a program when varde is not installed. Without `--`, npx takes options such as `--help` for itself.

| Exit code | Meaning |
| --- | --- |
| 0 | Nothing that fails: no problems, or only warnings |
| 1 | An error, or a warning in strict mode, or the config or Clang doesn't work |
| 2 | Wrong use, or a file that is not among `headers` and `docs` |

Strict mode is the option `strict`: `"ci"` (the default) fails on warnings only when the environment variable `CI` is set, and
`"always"` and `"never"` speak for themselves.

`--json` writes one object. When the config or Clang doesn't work, there is none, and the reason is on standard error.

| Field | Meaning |
| --- | --- |
| `version` | `1`. Another number means that fields changed or went away |
| `strict` | Whether warnings fail |
| `failed` | Whether one of `problems` makes the command fail |
| `problems` | A list of objects with `rule`, `severity` (`error` or `warning`), `message`, `suggestion` (text or null), `file`, `line` and `column` |
| `elsewhere` | With files on the command line: the number of problems in other places |
| `errorsElsewhere` | How many of those are errors, which can make the result for your files wrong |
| `unknownFiles` | Files from the command line that are not among `headers` and `docs` |

`file` is relative to the current folder, or absolute for files that are not yours, such as system headers. It is null for a
problem with the options. Lines and columns count from 1 (0 when there is no place), and columns in UTF-16 units, as in most
editors.

## Claude Code plugin

`claude-plugin/` has a skill that teaches Claude to write comments for varde, and a hook that runs `varde lint` after Claude
edits a header, and gives Claude the problems in that file. The hook says nothing when there are none, and does nothing in a
project without `varde.config.mjs`. It looks for the config in the folders around the header up to the root of the
repository, or else up to the folder of the project, and up to two levels below each of those. Because it runs that config and the varde next to it, headers
outside the project are left alone. A worktree of its repository belongs to the project; another repository inside it, such as a
submodule, does not, and then Claude hears that the header was not checked. It handles files with the usual extensions of headers, such as `.h` and `.hpp`, and `.dox`.

To try the plugin in one session, start Claude Code in your project with:

```sh
claude --plugin-dir /path/to/varde/claude-plugin
```

To install it for longer, use these commands inside Claude Code. It then uses the files in that folder, and takes over changes in
the next session:

```text
/plugin marketplace add /path/to/varde
/plugin install varde@varde
```

The hook uses the varde that your project has installed, and runs your `varde.config.mjs`. [Install](#install) says how to get it.

## Development

You need, besides what a website needs:

- [Bun](https://bun.sh) 1.4.4 or newer, to install packages and run scripts

```sh
bun install
bun run doctor     # checks all of the above, and says how to fix what is missing
```

The tests against real programs also need Doxygen 1.18.0 ([SPEC.md, section 12.2](SPEC.md)) and
`bun run fugacity`. The browser tests need `bunx playwright install chromium`.

| Command | Purpose |
| --- | --- |
| `bun run doctor` | Check this computer and the demo site's settings |
| `bun run check` | Type checking and linting |
| `bun run test` | Unit tests |
| `bun run fugacity` | Fetch the pinned commit of Fugacity that the tests read |
| `bun run test:real` | Tests with real libclang, Doxygen and Fugacity |
| `bun run test:coverage` | Both of the above, with the coverage rule |
| `bun run fugacity:build` | Build Fugacity's documentation in `test/fugacity/dist` |
| `bun run test:browser` | Build the demo sites and Fugacity's, and test them with Playwright |
| `bun run test:faults` | Put known faults into a copy of the code, and check that the tests notice |
| `bun run test:package` | Install the packed package in empty projects, with and without Starlight, and build sites there, also those of this file |
| `bun run build` | Compile `src` to `dist` |
| `bun run playground:dev` | Demo site, using `src` directly |
| `bun run demo` | Demo of the API pages with a made-up model, for work on the design |
| `bun run playground:build` | Demo site, using `dist` as an installed package would |

Use `bun run test`, never `bun test`, which starts Bun's own test runner.

## Licence

[MIT](LICENSE)
