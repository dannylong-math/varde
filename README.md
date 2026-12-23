# varde

varde reads C++ headers and their documentation comments with Clang, and turns them into pages inside an
[Astro](https://astro.build) website. API reference and hand-written guides then share one build, one search and
one theme. Comments keep Doxygen's syntax, but Doxygen itself is not needed.

**Status: early development.** The API pages work, with and without Starlight, including the sidebar and search,
and so do links from hand-written pages to the API, and live preview. The linter is still to come. [SPEC.md](SPEC.md) has the plan; section 13 lists the
checkpoints. varde is not on npm.

## Setup

You need:

- Node.js 22.23.4 or newer
- [Bun](https://bun.sh) 1.4.4 or newer, to install packages and run scripts
- Clang 18 or newer with libclang; on Ubuntu 26.04: `sudo apt install clang-22 libclang1-22`

```sh
bun install
bun run doctor     # checks all of the above, and says how to fix what is missing
```

The tests against real programs also need Doxygen 1.18.0 ([SPEC.md, section 12.2](SPEC.md)) and
`bun run fugacity`. The browser tests need `bunx playwright install chromium`.

## Commands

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
| `bun run test:package` | Install the packed package in empty projects, with and without Starlight, and build sites there |
| `bun run build` | Compile `src` to `dist` |
| `bun run playground:dev` | Demo site, using `src` directly |
| `bun run demo` | Demo of the API pages with a made-up model, for work on the design |
| `bun run playground:build` | Demo site, using `dist` as an installed package would |

Use `bun run test`, never `bun test`, which starts Bun's own test runner.

## In a website

`astro.config.mjs` gets the plugin, `cppDocs(options)` from `varde/starlight` or without Starlight `varde(options)`
from `varde/astro`. `src/content.config.ts` gets the collection `cpp: defineCollection({ loader: cppLoader() })`,
with `cppLoader` from `varde/loader`. The [demo site](playground) has both.

## In hand-written pages

Guides in Markdown and MDX can use what the headers say. [This one](playground/src/content/docs/harvest.mdx) has an
example of everything.

| Write | To get |
| --- | --- |
| `` `orchard::Tree` `` | A link, if this is the full name of something |
| `[a tree](cpp:orchard::Tree)` | A link with your own text |
| `[one tree](<cpp:orchard::fruit_mass(const Tree<T>&, T)>)` | A link to one of several overloads. `f(void)` is the one without parameters, and `f()` means all. In MDX, which has no `<…>` around addresses: `<a href="cpp:orchard::fruit_mass(const Tree<T>&, T)">one tree</a>` |
| `$h^2$`, or `$$` around a block | A formula, with the macros of `math.macros` |
| `<CppSymbol name="orchard::fruit_mass" overload={2} show={["signature", "params"]} />` | That part of the API page. Without `overload`, all overloads; without `show`, everything |
| `<CppSnippet file="examples/harvest.cpp" tag="plant" />` | The lines of that file between two lines `//! [plant]`. Without `tag`, the whole file |

- The components are for `.mdx`: `import { CppSnippet, CppSymbol } from "varde/components";`.
- `show` takes `signature`, `summary`, `description`, `params`, `returns`, `conditions`, `throws` and `source`.
- Files are looked for in the project's folder, and then in those of the option `examples`.
- Each API page lists the guides that mention it. Without Starlight, `varde(options, { guides: { collection: "guides", path: "guides" } })` says where they are, and a page with formulas needs `import "virtual:varde/theme"`.
- A name, file or part that doesn't exist is reported with its line in the guide, and so are links between guides that lead nowhere. For a name in backticks that is right all the same, write `<code>orchard::Gone</code>`.
- `math: { guides: false }` leaves formulas in guides to the site.
- varde adds its Markdown plugin itself. To choose its place among others, put `cppLinks()` from `varde/starlight` or `varde/astro` into `mdastPlugins` of `satteri()`. With another Markdown processor only `cpp:` links work.

## Live preview

While `astro dev` runs, saving a header updates the pages that are open, sidebar and index included, and they stay
where they were scrolled to. With Fugacity's 18 headers that takes 1.3 to 1.7 seconds, most of it for Clang.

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

## Options

Options are in `varde.config.mjs`, which both the website and the `varde` command read. See the
[demo site](playground/varde.config.mjs) for an example and
[src/core/options.ts](src/core/options.ts) for all options and defaults.

## Licence

[MIT](LICENSE)
