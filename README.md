# varde

varde reads C++ headers and their documentation comments with Clang, and turns them into pages inside an
[Astro](https://astro.build) website. API reference and hand-written guides then share one build, one search and
one theme. Comments keep Doxygen's syntax, but Doxygen itself is not needed.

**Status: early development.** There are no API pages yet. What works is loading libclang from Node, the options,
`varde doctor`, and a demo site without API pages. [SPEC.md](SPEC.md) has the plan; section 13 lists the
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
| `bun run test:browser` | Build the demo site and test it with Playwright |
| `bun run test:package` | Install the packed package in empty projects, with and without Starlight, and build sites there |
| `bun run build` | Compile `src` to `dist` |
| `bun run playground:dev` | Demo site, using `src` directly |
| `bun run demo` | Demo of the API pages with a made-up model, for work on the design |
| `bun run playground:build` | Demo site, using `dist` as an installed package would |

Use `bun run test`, never `bun test`, which starts Bun's own test runner.

## Options

Options are in `varde.config.mjs`, which both the website and the `varde` command read. See the
[demo site](playground/varde.config.mjs) for an example and
[src/core/options.ts](src/core/options.ts) for all options and defaults.

## Licence

[MIT](LICENSE)
