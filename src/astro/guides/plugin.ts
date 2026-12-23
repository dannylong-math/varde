/** The Sätteri plugin for hand-written pages: SPEC.md section 8. Not a remark plugin: Astro 7 doesn't use those by default. */
import { relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { MdastPluginDefinition } from "satteri";
import { guideParser } from "../../core/comments/markdown.ts";
import type { Features } from "../../core/comments/markdown.ts";
import { type GuideNode, type Mention, mentionsIn, readSource } from "../../core/guides/mentions.ts";
import type { Problem } from "../../core/model.ts";
import { formulaHtml } from "../formula.ts";
import { currentRun } from "../run.ts";
import { linesBefore } from "./lines.ts";
import { LINK, PLACE, PROBLEM, writeLink, writePlace, writeProblems } from "./marks.ts";
import type { Position } from "./marks.ts";

export const PLUGIN = "varde-cpp-links";

/** What Sätteri tells about a document before it reads it. The type has no name in its package. */
interface Document {
  sourceFormat: string;
  features: Features;
}

/** Sätteri calls it for each document. */
export type GuidePlugin = (document: Document) => MdastPluginDefinition;

const attributesOf = (attributes: Record<string, string>) => Object.entries(attributes).map(([name, value]) => ({ type: "mdxJsxAttribute", name, value }));

/**
 * The nodes for a formula. Its TeX is text, and the rest is HTML that nobody reads again: as Markdown, `$a*b*c$` would
 * have emphasis in it. So the text of a heading, from which Astro makes its address and its entry in the contents list,
 * has each formula once and not three times.
 */
function formulaNodes(html: string, tex: string, isMdx: boolean): object[] {
  // MDX has no HTML. Astro's `Fragment` shows a string as it is.
  const raw = (value: string): object => (isMdx ? { type: "mdxJsxTextElement", name: "Fragment", attributes: attributesOf({ "set:html": value }), children: [] } : { type: "html", value });
  const [, before = html, after] = /^([^]*<annotation encoding="application\/x-tex">)[^]*?(<\/annotation>[^]*)$/.exec(html) ?? [];
  return after === undefined ? [raw(before)] : [raw(before), { type: "text", value: tex }, raw(after)];
}

/**
 * Turns `[text](cpp:fugacity::EoS)` and `` `fugacity::EoS` `` in `.md` and `.mdx` into links to the API pages, and
 * shows formulas. `cppDocs` and `varde` add it by themselves, so this is only for a Markdown processor of your own, or
 * to choose its place among other plugins:
 *
 * ```js
 * markdown: { processor: satteri({ mdastPlugins: [cppLinks()] }) }
 * ```
 */
export function cppLinks(): GuidePlugin {
  const plugin: GuidePlugin = ({ sourceFormat, features }) => {
    const isMdx = sourceFormat === "mdx";
    /** Of a guide with prices, which is read again without them. Sätteri then knows no positions. */
    let known: Mention[] | null = null;
    return {
      name: PLUGIN,
      options: { position: true },
      before(root, context) {
        if (!currentRun()) throw new Error("cppLinks() needs the options of varde: add cppDocs(…) to Starlight's plugins, or varde(…) to Astro's integrations");
        if (!currentRun()?.options.math.guides || !mentionsIn(root as GuideNode, context.source).some(({ node }) => node.type === "inlineMath")) return;
        const { source, mentions } = readSource(context.source, guideParser(isMdx, features));
        if (source === context.source) return;
        known = mentions;
        context.replaceNode(root, { raw: source });
      },
      after(root, context) {
        type Target = Parameters<typeof context.replaceNode>[0];
        const run = currentRun() as NonNullable<ReturnType<typeof currentRun>>;
        const mentions = mentionsIn(root as GuideNode, context.source) as Mention<GuideNode & Target>[];
        const { source, fileURL } = context;
        const path = fileURL && fileURLToPath(fileURL);
        const file = path === undefined ? null : relative(run.root, path).replaceAll(sep, "/");
        let before: number | null = null;
        const at = ({ line, column }: Mention): Position => {
          before ??= path === undefined ? 0 : linesBefore(path, source);
          return { file, line: line + before, column };
        };
        for (const [i, found] of mentions.entries()) {
          const { node } = found;
          const mention = known?.[i] ?? found;
          switch (mention.kind) {
            case "link": {
              const mark = writeLink({ ...at(mention), name: mention.name, isGuess: false });
              if (node.type === "mdxJsxFlowElement" || node.type === "mdxJsxTextElement") context.setAttribute(node as never, LINK, mark);
              else context.setField(node, "data", { ...node.data, hProperties: { ...(node.data as { hProperties?: object } | undefined)?.hProperties, [LINK]: mark } });
              break;
            }
            case "code": {
              // Most code is no name at all.
              if (!mention.name.includes("::")) break;
              const mark = writeLink({ ...at(mention), name: mention.name, isGuess: true });
              // In MDX, an element that is written as such is never one of the site's own components, which could lose the mark.
              const link = isMdx
                ? { type: "mdxJsxTextElement", name: "a", attributes: attributesOf({ [LINK]: mark }), children: [] }
                : { type: "link", url: "", data: { hProperties: { href: null, [LINK]: mark } }, children: [] };
              context.wrapNode(node, link);
              break;
            }
            case "lost": {
              // One piece of text can have several.
              const all = mentions.flatMap((one, j) => (one.kind === "lost" && one.node === node ? [known?.[j] ?? one] : [])).filter((one) => one.kind === "lost" && !one.isMeant);
              if (all.length === 0 || mentions.findIndex((one) => one.node === node) !== i) break;
              const problem = writeProblems(...all.map((one): Problem => ({
                rule: "unresolved-link", severity: "warning", message: "This link to a C++ name is shown as text, because Markdown does not take it for a link",
                suggestion: "Write [text](<cpp:name(types)>), with \\< and \\> for each < and > in the name", ...at(one),
              })));
              // It is gone when the middleware has read it.
              const link = isMdx
                ? { type: "mdxJsxTextElement", name: "a", attributes: attributesOf({ [PROBLEM]: problem }), children: [] }
                : { type: "link", url: "", data: { hProperties: { href: null, [PROBLEM]: problem } }, children: [] };
              context.wrapNode(node, link);
              break;
            }
            case "symbol":
            case "snippet":
              context.setAttribute(node as never, PLACE, writePlace(at(mention)));
              break;
            case "math": {
              if (!run.options.math.guides) break;
              const { tex, display } = mention;
              const { html, error } = formulaHtml(tex, display, run.options.math.macros);
              const isBlock = node.type === "math";
              if (html === null) {
                const attributes = {
                  class: "varde-invalid", title: "KaTeX can't read this formula",
                  [PROBLEM]: writeProblems({ rule: "math-invalid", severity: "warning", message: error, suggestion: null, ...at(mention) }),
                };
                const code = isMdx
                  ? { type: "mdxJsxTextElement", name: "code", attributes: attributesOf(attributes), children: [{ type: "text", value: tex }] }
                  : { type: "inlineCode", value: tex, data: { hProperties: attributes } };
                context.replaceNode(node, (isBlock ? { type: "paragraph", children: [code] } : code));
                break;
              }
              // `$$x$$` can be in the middle of a paragraph, where a `div` can't.
              const box = isBlock ? "div" : "span";
              const shown = display ? `<${box} class="varde-equation varde-scroll" data-label="Equation">${html}</${box}>` : html;
              if (!isBlock) context.replaceNode(node, formulaNodes(shown, tex, isMdx) as never);
              else context.replaceNode(node, (isMdx ? { type: "mdxJsxFlowElement", name: "Fragment", attributes: attributesOf({ "set:html": shown }), children: [] } : { type: "html", value: shown }) as never);
              break;
            }
            case "url":
          }
        }
      },
    };
  };
  // For whoever looks for it in a list of plugins.
  return Object.defineProperty(plugin, "name", { value: PLUGIN });
}
