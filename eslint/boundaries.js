// The import boundaries of CLAUDE.md and SPEC.md section 6.3, as one ESLint rule. It looks at every way of
// naming a module: import, export ... from, import() and import types.
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

/**
 * For each folder of `src`: the other folders it may import from, and the packages it may use.
 * `node` stands for Node's own modules. Packages that aren't listed are errors, so using one is a decision.
 * @type {Record<string, { folders: string[], packages: string[] }>}
 */
const ALLOWED = {
  // Pure: the same input always gives the same output, without files, clock, network or environment.
  // `satteri` is Astro's Markdown parser: native code, but its functions are synchronous and depend only on their
  // arguments. Only importing it is not pure: that looks for the binary for this platform, with `fs` and
  // `process.env`, and throws when it is missing. So only `src/core/comments/markdown.ts` imports it, and
  // `src/index.ts`, which every config file loads, must not reach that file.
  // `katex` writes HTML as text; without a document it does nothing but compute.
  core: { folders: [], packages: ["zod", "satteri", "katex"] },
  // The only code that calls libclang.
  clang: { folders: ["core"], packages: ["node", "koffi"] },
  // Reads a project from disk into a model: `clang`, then `core`.
  load: { folders: ["core", "clang"], packages: ["node"] },
  // `virtual:varde/…` are the modules that its own Vite plugin makes, and `astro:content` is Astro's.
  // `satteri` is for the types of its plugins. The code that runs it is in `core`.
  // `chokidar` follows files for the live preview. Astro uses it too.
  astro: { folders: ["core", "clang", "load"], packages: ["node", "astro", "satteri", "katex", "shiki", "chokidar", "virtual:varde", "astro:content"] },
  // The only code that knows Starlight. `virtual:starlight/user-config` has its settings after all plugins have run.
  starlight: { folders: ["core", "astro"], packages: ["node", "astro", "@astrojs/starlight", "virtual:starlight"] },
  cli: { folders: ["core", "clang", "load"], packages: ["node"] },
  // `src/index.ts`, which every config file loads.
  index: { folders: ["core"], packages: [] },
};

/** @param {string} specifier */
function packageOf(specifier) {
  if (specifier.startsWith("node:")) return "node";
  return specifier.split("/", specifier.startsWith("@") ? 2 : 1).join("/");
}

/** @type {import("eslint").Rule.RuleModule} */
export default {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      outside: "Code in src must not import {{target}}, which is outside src.",
      folder: "src/{{from}} must not import src/{{to}}.",
      package: "src/{{from}} must not import {{name}}. See eslint/boundaries.js.",
      dynamic: "Import a fixed name, so that the import boundaries can be checked.",
    },
  },
  create(context) {
    const [top, from = "index"] = relative(root, context.filename).split(sep);
    if (top !== "src") return {};
    const folder = from.includes(".") ? "index" : from;
    const allowed = ALLOWED[folder];
    if (!allowed) throw new Error(`Add src/${folder} to eslint/boundaries.js`);

    /** @param {any} node @param {any} source */
    function check(node, source) {
      if (!source) return;
      if (typeof source.value !== "string") {
        context.report({ node, messageId: "dynamic" });
        return;
      }
      const specifier = source.value;
      if (!specifier.startsWith(".") && !specifier.startsWith("/")) {
        const name = packageOf(specifier);
        if (!allowed?.packages.includes(name)) {
          context.report({ node, messageId: "package", data: { from: folder, name } });
        }
        return;
      }
      const target = relative(root, join(dirname(context.filename), specifier));
      const [targetTop, to = ""] = target.split(sep);
      if (specifier.startsWith("/") || targetTop !== "src") {
        context.report({ node, messageId: "outside", data: { target: specifier.startsWith("/") ? specifier : target } });
      } else if (to !== folder && !allowed?.folders.includes(to)) {
        context.report({ node, messageId: "folder", data: { from: folder, to } });
      }
    }

    return {
      ImportDeclaration: (node) => check(node, node.source),
      ExportNamedDeclaration: (node) => check(node, node.source),
      ExportAllDeclaration: (node) => check(node, node.source),
      ImportExpression: (node) => check(node, node.source),
      /** @param {any} node */
      TSImportType: (node) => check(node, node.source ?? node.argument?.literal),
    };
  },
};
