/** The Sätteri plugin for hand-written pages: SPEC.md section 8. Not a remark plugin: Astro 7 doesn't use those by default. */
import { relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { MdastPluginDefinition } from "satteri";
import { type GuideNode, type Mention, mentionsIn } from "../../core/guides/mentions.ts";
import { formulaHtml } from "../formula.ts";
import { currentRun } from "../run.ts";
import { linesBefore } from "./lines.ts";
import { LINK, PLACE, PROBLEM, writeLink, writePlace, writeProblem } from "./marks.ts";
import type { Position } from "./marks.ts";

export const PLUGIN = "varde-cpp-links";

const escape = (text: string): string => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/**
 * Turns `[text](cpp:fugacity::EoS)` and `` `fugacity::EoS` `` in `.md` and `.mdx` into links to the API pages, and
 * shows formulas. `cppDocs` and `varde` add it by themselves, so this is only for a Markdown processor of your own, or
 * to choose its place among other plugins:
 *
 * ```js
 * markdown: { processor: satteri({ mdastPlugins: [cppLinks()] }) }
 * ```
 */
export function cppLinks(): MdastPluginDefinition {
  return {
    name: PLUGIN,
    options: { position: true },
    before(root, context) {
      type Target = Parameters<typeof context.replaceNode>[0];
      const mentions = mentionsIn(root as GuideNode, context.source) as Mention<GuideNode & Target>[];
      const { source, fileURL } = context;
      const run = currentRun();
      if (!run) throw new Error("cppLinks() needs the options of varde: add cppDocs(…) to Starlight's plugins, or varde(…) to Astro's integrations");
      const path = fileURL && fileURLToPath(fileURL);
      const file = path === undefined ? null : relative(run.root, path).replaceAll(sep, "/");
      let before: number | null = null;
      const at = ({ line, column }: Mention): Position => {
        before ??= path === undefined ? 0 : linesBefore(path, source);
        return { file, line: line + before, column };
      };
      for (const mention of mentions) {
        const { node } = mention;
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
            context.wrapNode(node, { type: "link", url: "", data: { hProperties: { href: null, [LINK]: mark } }, children: [] } as never);
            break;
          }
          case "symbol":
          case "snippet":
            context.setAttribute(node as never, PLACE, writePlace(at(mention)));
            break;
          case "money":
            if (run.options.math.guides) context.replaceNode(node, { raw: mention.source.replaceAll("$", "\\$") });
            break;
          case "math": {
            if (!run.options.math.guides) break;
            const { html, error } = formulaHtml(mention.tex, mention.display, run.options.math.macros);
            const problem = error === null ? "" : escape(writeProblem({ rule: "math-invalid", severity: "warning", message: error, suggestion: null, ...at(mention) }));
            const shown = html ?? `<code class="varde-invalid" title="KaTeX can't read this formula" ${PROBLEM}="${problem}">${escape(mention.tex)}</code>`;
            // `$$x$$` can be in the middle of a paragraph, where a `div` can't.
            const Box = node.type === "math" ? "div" : "span";
            const raw = mention.display && html !== null ? `<${Box} class="varde-equation varde-scroll" data-label="Equation">${html}</${Box}>` : shown;
            context.replaceNode(node, { raw, mdxExpressions: false });
            break;
          }
          case "url":
        }
      }
    },
  };
}
