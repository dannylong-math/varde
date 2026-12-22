# varde

C++ documentation tool for Astro. `SPEC.md` is the source of truth; section numbers below refer to it.

## Commands

- `bun install`: install packages. Exact versions only (`bunfig.toml` sets `exact`).
- `bun run check`: type checking and linting (`tsc`, `astro check`, ESLint).
- `bun run test`: Vitest unit tests on Node. **Never `bun test`**, which starts Bun's own runner.
- `bun run test:real`: tests that need libclang, Doxygen 1.18.0 and the pinned Fugacity.
- `bun run test:coverage`: both, with the 100% rule. One file: `bunx vitest run src/clang/ffi.real.test.ts`.
- `bun run test:browser`: builds the playground, the demo of `test/model` and Fugacity's site (`test/fugacity`) with each preset, then Playwright. The tests of the live preview need no build: `VARDE_TEST_SITES=none bunx playwright test live.browser`. Needs `bun run fugacity`. `VARDE_TEST_PORT` changes the ports.
- `bun run demo`: development server for that demo (`test/demo`), to work on the components without libclang.
- `bun run fugacity:build [name]`: only Fugacity's sites, or one of `test/fugacity/sites.js`.
- `bun run test:faults [words]`: puts each fault of `test/faults.js` into a temporary copy and requires the test that is meant for it (`noticedBy`) to fail. When code that a fault changes has moved, update the fault.
- `bun run test:package`: installs the packed package in empty projects, with and without Starlight, and builds the playground's pages there, on plain Node.
- `node test/plugin/trial.ts`: the trial task for the skill in `claude-plugin`; the file says how.
- `bun run fugacity`: fetch the pinned Fugacity commit into `.cache/fugacity`.

Unit tests are `*.test.ts` next to the code; `*.component.test.ts` render components with Astro's container API; tests that need real programs are `*.real.test.ts`; `*.site.test.ts` need both. `test/site` builds whole small sites.

`dist` is what users get, because Node does not strip types inside `node_modules`. Development runs `src`
directly: `node src/cli/main.ts`, or `--conditions=varde-source` for `import "varde"`. So write only TypeScript that
Node can strip, and import with `.ts` extensions.

## Boundaries (enforced by ESLint, see `eslint/boundaries.js`)

- `src/clang` is the only code that calls libclang. It returns plain data (`src/core/raw.ts`).
- `src/core` is pure: no Astro, no libclang, no files, clock, network or environment. Its Markdown parser, Sätteri, is
  native code: only `src/core/comments/markdown.ts` imports it, and `src/index.ts` must not load that file. Keep its
  version equal to the one Astro uses (`test/repo/satteri.test.ts`).
- `src/load` reads a project from disk and joins the two: it calls `src/clang`, then `src/core`, and reads the files for
  `@snippet`. The command line and Astro start there. It imports no Astro.
- Nothing in `src` imports from `test`.
- Which problems fail a build or a command is decided only in `src/core/severity.ts`.
- All Starlight code is in `src/starlight`.
- The product must run on Node: no Bun-only APIs such as `Bun.file`.

## Rules

- `src/core/raw.ts` and `src/core/model.ts` are the contract between stages. Change them deliberately and update every user in the same commit.
- **Never regenerate an expected result just to make a test pass.** Work out by reading the C++ what is right, then fix the code or the expectation. Updating approved results is a separate command and a separate commit.
- Write the fixture and expected model first, see the test fail, then implement.
- A new lint rule needs a bad header in `test/lint/bad` and a line in the skill's `references/lint-rules.md`. All C++ in the skill is linted in the tests.
- Nothing disappears silently: what can't be handled becomes a `Problem` or a suppressed symbol with a rule.
- A missing link is better than a wrong one.
- 100% line and branch coverage for `src/core` and `src/clang`. Don't add ignore pragmas to get there.
- Source offsets are UTF-16 indexes into the file text. libclang reports UTF-8 bytes; `src/clang` converts.
- Components contain no literal colours or font names, only CSS variables.
- Every generated link goes through the one function that adds `base`: `src/astro/urls.ts`.
- The development server replaces the model, `run.loaded`, while it runs. So whatever is computed from the model and kept has to be compared with the model that it came from before each use, as `loadSite` in `src/astro/data.ts` does. In that server, `src/astro/live.ts` decides what is shown, `watch.ts` follows the files, and `reader.ts` reads in another process.
- `src/astro/check` compares the finished HTML of every build with the model. New content on a page must be known to it, and what it finds is a mistake in varde.
- Astro 7 renders Markdown with Sätteri: write Sätteri plugins, not remark or rehype plugins. It also removes spaces between inline elements by default, which would corrupt signatures.
- Look up Astro 7, Starlight and Sätteri in the installed package source or official docs, not from memory.
