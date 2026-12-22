import { markdownToMdast, mdxToMdast } from "satteri";
import { describe, expect, it } from "vitest";
import { readMentions } from "../comments/markdown.ts";
import { type GuideNode, linkTo, type Mention, mentionsIn } from "./mentions.ts";

const features = { math: true, directive: true };
const show = ({ node: _node, line, column, kind, ...rest }: Mention): string => [`${line}:${column}`, kind, ...Object.values(rest).map(String)].join(" ");
const markdown = (text: string): string[] => mentionsIn(markdownToMdast(text, { features }) as GuideNode, text).map(show);
const mdx = (text: string): string[] => mentionsIn(mdxToMdast(text, { features }) as GuideNode, text).map(show);

describe("a guide in Markdown", () => {
  it("has links and inline code, but nothing in code blocks counts", () => {
    expect(markdown("[a](cpp:f::A) and `f::B`\n\n```cpp\nf::C [x](cpp:f::D)\n```\n\n    f::E\n\n## `f::F`\n\n[g](/g/ \"Title\") <cpp:f::H>")).toEqual([
      "1:1 link f::A", "1:19 code f::B", "9:4 code f::F", "11:1 url /g/", "11:18 link f::H",
    ]);
  });

  it("can have links with a definition, of which the first counts", () => {
    expect(markdown("[a][k], [k] and [none][x]\n\n[k]: cpp:f::A\n[k]: cpp:f::B\n[u]: /unused/")).toEqual(["1:1 link f::A", "1:9 link f::A"]);
  });

  it("has no second link inside a link", () => {
    expect(markdown("[`f::A`](cpp:f::B) [**`f::A`**][k]\n\n[k]: /k/")).toEqual(["1:1 link f::B", "1:20 url /k/"]);
  });

  it("can have names with spaces, brackets and percent signs", () => {
    expect(markdown("[a](<cpp:f(int, double) const>) [b](cpp:f(int*)) [c](cpp:B<int>) [d](cpp:f%20x) [e](cpp:N::operator%) [f](CPP:f)")
      .map((line) => line.replace(/^\S+ link /, ""))).toEqual(["f(int, double) const", "f(int*)", "B<int>", "f x", "N::operator%", "f"]);
    expect(linkTo("cpp:operator%")).toEqual({ kind: "link", name: "operator%" });
  });

  it("is read inside notes and tables", () => {
    expect(markdown(":::note[See `f::A`]\nAnd `f::B`.\n:::\n\n| a |\n| - |\n| `f::C` |").map((line) => line.replace(/^\S+ /, "")).sort()).toEqual(["code f::A", "code f::B", "code f::C"]);
  });
});

describe("formulas", () => {
  it("are told from money", () => {
    expect(markdown("$x_i$ and $ y $ or $$z$$\n\n$$\na\n$$")).toEqual(["3:1 math a true", "1:1 math x_i false", "1:11 math y false", "1:20 math z true"]);
    expect(markdown("From $5 to $10.")).toEqual(["1:6 money $5 to $"]);
    expect(markdown("From $5 to $ten.")).toEqual(["1:6 money $5 to $"]);
    expect(markdown("$5$ is five.")).toEqual(["1:1 math 5 false"]);
  });
});

describe("a guide in MDX", () => {
  it("has embedded symbols and snippets, and links in elements", () => {
    expect(mdx(`import { CppSymbol } from "varde/components";

<CppSymbol name="f::A" />
<CppSymbol name={'f::B'} overload={2} show={["params"]} />
<CppSymbol name={name} />
<CppSymbol name />
<CppSnippet file="a.cpp" />

<a href="cpp:f::C">\`f::D\`</a> <Card>\`f::E\`</Card> <LinkCard href="/x/" /> <a href={url}>\`f::F\`</a>`)).toEqual([
      "3:1 symbol f::A null", "4:1 symbol f::B 2", "5:1 symbol null null", "6:1 symbol null null", "7:1 snippet",
      "9:1 link f::C", "9:51 url /x/", "9:37 code f::E",
    ]);
  });
});

it("needs no positions or definitions, which nodes from another plugin lack", () => {
  const children = [{ type: "inlineCode", value: "f::A" }, { type: "linkReference", identifier: "gone" }];
  expect(mentionsIn({ type: "root", children }, "").map(show)).toEqual(["0:0 code f::A"]);
});

it("can be found in the source of both kinds of guides", () => {
  expect(readMentions("$x$ <CppSymbol name='a' />", { isMdx: false, math: true }).map(show)).toEqual(["1:1 math x false"]);
  expect(readMentions("$x$ <CppSymbol name='a' />", { isMdx: true, math: false }).map(show)).toEqual(["1:5 symbol a null"]);
});
