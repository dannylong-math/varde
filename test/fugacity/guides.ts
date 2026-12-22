/**
 * Fugacity's own guides with the features of varde: SPEC.md sections 8 and 13. Made from the pinned copy, which stays as
 * it is, so that this repository has no second copy of its text.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { fugacity } from "../support/tools.ts";

/** Where the site has them. Git ignores these. */
export const GUIDES = fileURLToPath(new URL("src/content/docs/guides/", import.meta.url));
export const EXAMPLES = fileURLToPath(new URL("examples/", import.meta.url));

/** Replaces text that must be there exactly once, so that a new version of Fugacity can't go wrong without a word. */
function edit(text: string, changes: readonly (readonly [from: string, to: string])[]): string {
  return changes.reduce((result, [from, to]) => {
    const count = result.split(from).length - 1;
    if (count !== 1) throw new Error(`Fugacity's guides contain this ${count} times:\n${from}`);
    return result.replace(from, () => to);
  }, text);
}

/** Text between two others. */
function between(text: string, from: string, to: string): string {
  const start = text.indexOf(from);
  const end = text.indexOf(to, start);
  if (start < 0 || end < 0) throw new Error(`Fugacity's guides have nothing from ${from} to ${to}`);
  return text.slice(start, end);
}

export interface Guides {
  /** By file name. */
  pages: Record<string, string>;
  examples: Record<string, string>;
  /** How many links to `/api/` have become links to a name. */
  links: number;
}

export function convertGuides(folder = join(fugacity(), "docs")): Guides {
  let links = 0;
  const read = (name: string): string =>
    readFileSync(join(folder, `${name}.md`), "utf8")
      // Starlight shows the title of the front matter.
      .replace(/^# .*\n+/m, "")
      .replace(/\[(`([\w:]+)`)([^\]]*)\]\(\/api\/\)/g, (_, code: string, name: string, more: string) => {
        links++;
        return name.includes("::") && more === "" ? code : `[${code}${more}](cpp:${name})`;
      });

  const tutorial = read("tutorial");
  // The guide's own program is the only one of Fugacity that is an example and not a test. It can be compiled, but not
  // linked without Enzyme's plugin for Clang.
  const fence = between(tutorial, "```cpp\n#include <fugacity/fugacity.hpp>", "\n```\n");
  const program = edit(`${fence.slice("```cpp\n".length).trimEnd()}\n`, [
    ["    const double T = 320.0; // K\n", "    //! [state]\n    const double T = 320.0; // K\n"],
    ["c * x[1]}; // mol/m^3\n", "c * x[1]}; // mol/m^3\n    //! [state]\n"],
  ]);
  const state = between(tutorial, "```cpp\nconst double T = 320.0;", "```\nThe mole fractions");
  return {
    pages: {
      "introduction.md": read("introduction"),
      "getting-started.md": edit(read("getting-started"), [["(/tutorial.html)", "(../tutorial/)"]]),
      "concepts.md": read("concepts"),
      "implementing-a-new-eos.md": read("implementing-a-new-eos"),
      "tutorial.mdx": edit(tutorial, [
        ["\n---\n\n", '\n---\n\nimport { CppSnippet, CppSymbol } from "varde/components";\n\n'],
        [`${state}\`\`\`\n`, '<CppSnippet file="tutorial.cpp" tag="state" />\n\n'],
        ["The calculated properties use", '\nAll of these have the same parameters:\n\n<CppSymbol name="fugacity::calc_pressure" overload={1} show={["signature", "params", "returns"]} />\n\nThe calculated properties use'],
        [`${fence}\n\`\`\`\n`, '<CppSnippet file="tutorial.cpp" />\n\n'],
      ]),
    },
    examples: { "tutorial.cpp": program },
    links,
  };
}

export function writeGuides(): void {
  const { pages, examples } = convertGuides();
  for (const [target, files] of [[GUIDES, pages], [EXAMPLES, examples]] as const) {
    mkdirSync(target, { recursive: true });
    for (const [name, text] of Object.entries(files)) writeFileSync(join(target, name), text);
  }
}
