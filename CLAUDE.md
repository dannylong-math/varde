# varde

C++ documentation tool for Astro. `SPEC.md` is the source of truth; section numbers below refer to it.

## Commands

- `bun install`: install packages. Exact versions only (`bunfig.toml` sets `exact`).
- `bun run check`: type checking and linting (`tsc`, `astro check`, ESLint).
- `bun run test`: Vitest unit tests on Node. **Never `bun test`**, which starts Bun's own runner.
- `bun run test:real`: tests that need libclang, Doxygen 1.18.0 and the pinned Fugacity.
- `bun run test:browser`: Playwright.
- `bun run fugacity`: fetch the pinned Fugacity commit into `.cache/fugacity`.

## Boundaries (enforced by ESLint)

- `src/clang` is the only code that calls libclang. It returns plain data (`src/core/raw.ts`).
- `src/core` is pure: no Astro, no libclang, no files, clock, network or environment.
- Nothing in `src` imports from `test`.
- All Starlight code is in `src/starlight`.
- The product must run on Node: no Bun-only APIs such as `Bun.file`.

## Rules

- `src/core/raw.ts` and `src/core/model.ts` are the contract between stages. Change them deliberately and update every user in the same commit.
- **Never regenerate an expected result just to make a test pass.** Work out by reading the C++ what is right, then fix the code or the expectation. Updating approved results is a separate command and a separate commit.
- Write the fixture and expected model first, see the test fail, then implement.
- Nothing disappears silently: what can't be handled becomes a `Problem` or a suppressed symbol with a rule.
- A missing link is better than a wrong one.
- 100% line and branch coverage for `src/core` and `src/clang`. Don't add ignore pragmas to get there.
- Source offsets are UTF-16 indexes into the file text. libclang reports UTF-8 bytes; `src/clang` converts.
- Components contain no literal colours or font names, only CSS variables.
- Every generated link goes through the one function that adds `base`.
- Astro 7 renders Markdown with Sätteri: write Sätteri plugins, not remark or rehype plugins. It also removes spaces between inline elements by default, which would corrupt signatures.
- Look up Astro 7, Starlight and Sätteri in the installed package source or official docs, not from memory.
