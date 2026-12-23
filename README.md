# varde

varde reads C++ headers and their documentation comments with Clang, and turns them into pages inside an
[Astro](https://astro.build) website. API reference and hand-written guides then share one build, one search and
one theme. Comments keep Doxygen's syntax, but Doxygen itself is not needed.

**Status: early development.** The API pages work, with and without Starlight, including the sidebar and search,
and so do links from hand-written pages to the API, and live preview. `varde lint` and the Claude Code plugin check comments and help to write them. [SPEC.md](SPEC.md) has the plan; section 13 lists the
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

## Checking comments

`varde lint` checks the documentation comments without building a site. Run it in the folder with `varde.config.mjs`, or
name that file with `--config`:

```sh
npx --no varde lint                       # everything
npx --no varde lint ../include/shop.hpp   # reports only this file, but reads all, so that links work
npx --no varde lint --json                # for programs
```

```text
../include/shop.hpp:4:5  warning  unknown-command
    Unknown command @parm
    Fix: Write @param

1 warning found.
```

[SPEC.md, section 10.1](SPEC.md) lists the rules. `undocumented` is off unless the config has `lint: { undocumented: true }`.

`--no` keeps npx from downloading a program when varde is not installed.

| Exit code | Meaning |
| --- | --- |
| 0 | Nothing that fails: no problems, or only warnings |
| 1 | An error, or a warning in strict mode, or the config or Clang doesn't work |
| 2 | Wrong use, or a file that is not among `headers` and `docs` |

Strict mode is the option `strict`: `"ci"` (the default) fails on warnings only when the environment variable `CI` is set, and
`"always"` and `"never"` speak for themselves. An `unhandled-declaration` about a using declaration never fails.

`--json` writes one object. When the config or Clang doesn't work, there is none, and the reason is on standard error.

| Field | Meaning |
| --- | --- |
| `version` | `1`. Another number means that fields changed or went away |
| `strict` | Whether warnings fail |
| `failed` | Whether one of `problems` makes the command fail |
| `problems` | A list of objects with `rule`, `severity` (`error` or `warning`), `message`, `suggestion` (text or null), `file`, `line` and `column` |
| `elsewhere` | With files on the command line: the number of problems in other places |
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

The hook uses the varde that your project has installed, and runs your `varde.config.mjs`. varde is not on npm yet, so build it in its
own folder with `bun install && bun run build`, and then in the folder of your website run `npm install /path/to/varde`.

## Licence

[MIT](LICENSE)
