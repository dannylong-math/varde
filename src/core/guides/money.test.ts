import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { guideParser, readMentions } from "../comments/markdown.ts";
import { escapePrices } from "./money.ts";

const markdown = guideParser(false, { math: true });
const escaped = (text: string): string => escapePrices(text, markdown).source;
const found = (text: string, isMdx = false): string[] => readMentions(text, { isMdx, math: true }).map((mention) => {
  const { line, column, kind } = mention;
  return `${line}:${column} ${kind} ${mention.kind === "math" ? mention.tex : mention.kind === "url" ? mention.url : "name" in mention ? String(mention.name) : ""}`;
});

describe("a price", () => {
  it("does not take the first $ of a formula", () => {
    expect(escaped("It costs $5 when $x$ and $y$ hold.")).toBe("It costs \\$5 when $x$ and $y$ hold.");
    expect(found("It costs $5 when $x$ and $y$ hold, or $10.")).toEqual(["1:18 math x", "1:26 math y"]);
    expect(found("- $5, $x$\n- **$6** or **$7**, $y$\n\n| $8 | $9 or $z$ |\n| - | - |")).toEqual(["1:7 math x", "2:21 math y", "4:14 math z"]);
  });

  it("leaves everything after it as it is", () => {
    expect(found("From $5 for `f::A` and [b](cpp:f::B) to $10")).toEqual(["1:13 code f::A", "1:24 link f::B"]);
    expect(escaped("$5 (`a$b`) or \\$6 or $7")).toBe("\\$5 (`a$b`) or \\$6 or $7");
    expect(escaped("**$5** to **$10**")).toBe("**\\$5** to **$10**");
    // The two backticks are no code while a price is in their way.
    expect(escapePrices("$``$5> $`", markdown)).toMatchObject({ source: "\\$``\\$5> $`", added: [0, 4] });
    expect(escaped("é 😀 $5 to $10")).toBe("é 😀 \\$5 to $10");
    expect(found("é 😀 $5 to $6 `f::A`")).toEqual(["1:15 code f::A"]);
  });

  it("can stand before a formula with braces in MDX, where those are code elsewhere", () => {
    expect(found("$5 to $10 and $\\frac{a}{b}$ <CppSymbol name=\"f::A\" />", true)).toEqual(["1:15 math \\frac{a}{b}", "1:29 symbol f::A"]);
  });

  it("is not looked for where all is right", () => {
    for (const text of ["$x$ and $ y $", "$$5$$ 6", "a\n\n$$\n5 \n$$", "`$5` and `$6`", "only $5"]) expect(escaped(text)).toBe(text);
  });

  it("is found in any text, which stays the same but for backslashes", async () => {
    const part = fc.constantFrom("$", "$", "$$", "5", "x", " ", "`", "``", "\\", "*", "**", "_", "|", "\n", "\n\n", "- ", "> ", "[a](b)", "<b>", "é");
    await fc.assert(fc.property(fc.array(part, { maxLength: 25 }).map((parts) => parts.join("")), (text) => {
      const { source, added } = escapePrices(text, markdown);
      expect([...added].reverse().reduce((all, at) => all.slice(0, at) + all.slice(at + 1), source)).toBe(text);
      expect(added.every((at) => source.startsWith("\\$", at))).toBe(true);
      expect(escaped(source)).toBe(source);
    }), { numRuns: 2000 });
  });
});
