/** Random C++. The invariants of SPEC.md section 11.4 must hold for all of it, and names must mean what Clang says. */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildModel } from "../../src/core/build/build.ts";
import type { Model } from "../../src/core/model.ts";
import type { RawProgram } from "../../src/core/raw.ts";
import { readSource } from "../support/build.ts";

/** Few names, some of which differ only in case, so that they clash. */
const name = fc.constantFrom("a", "A", "b", "B", "box", "Box", "thing");

// -------------------------------------------------------------- anything goes

const comment = fc.constantFrom(
  "/// Text.", "/// `a::b`, box() and A::B().", "/// @ingroup g", "/// @ingroup g\n/// Text.", "/// @internal", "/// @name N\n/// @{", "/// @name A\n",
  "/// @{", "/// @}", "/// @copydoc a", "/// @copydoc box\n/// Text.", "/// @see A, b", "/// @defgroup g G", "/// @defgroup h H\n/// @ingroup g\n/// @{",
  "// Ordinary.", "/** Block. */", "///< Before.", "/// @param x X [K].", "/// @file\n/// File.", "/// @anchor a Text, @ref a.", "/// @namespace a\n/// Text.",
);
const maybeComment = fc.option(comment, { nil: "", freq: 2 });
const leaf = fc.oneof(
  name.map((id) => `void ${id}();`),
  fc.tuple(name, fc.constantFrom("int", "double", "const char*")).map(([id, type]) => `void ${id}(${type} x);`),
  name.map((id) => `extern int ${id};`),
  name.map((id) => `enum class ${id} { a, /** B. */ B };`),
  name.map((id) => `using ${id} = int;`),
  name.map((id) => `template <class T> struct ${id} { T x; };`),
  name.map((id) => `struct ${id};`),
  name.map((id) => `#define ${id}_MACRO(x) x`),
  fc.constantFrom("union { int u; double v; };", "enum { e1, e2 };", "struct { int x; } point;", ";", "#if 0\n/// Skipped.\nint no;\n#endif"),
);
const { scope } = fc.letrec<{ scope: string }>((tie) => ({
  scope: fc.tuple(
    fc.constantFrom("namespace", "struct"), name,
    fc.array(fc.tuple(maybeComment, fc.oneof({ maxDepth: 2, withCrossShrink: true }, leaf, tie("scope"))), { maxLength: 6 }), maybeComment,
  ).map(([kind, id, members, last]) => {
    const body = members.map(([doc, code]) => `${doc}\n${code}`).join("\n");
    return `${kind} ${id} {\n${body}\n${last}\n}${kind === "struct" ? ";" : ""}`;
  }),
}));
const anything = fc.array(fc.tuple(maybeComment, scope), { minLength: 1, maxLength: 3 })
  .map((parts) => parts.map(([doc, code]) => `${doc}\n${code}`).join("\n"));

it("keeps the invariants", async () => {
  await fc.assert(
    fc.property(anything, fc.boolean(), fc.boolean(), (text, undocumented, isPrivate) => {
      // Much of it is wrong C++. What Clang makes of it must still be complete and consistent.
      const { program, options } = readSource(text, { namespaces: ["::"], include: { undocumented, private: isPrivate, internalNamespaces: ["thing"] } });
      const model = buildModel(program, options);
      expect(model.problems.filter(({ rule }) => rule === "invariant")).toEqual([]);
      const paths = Object.values(model.pages).map(({ path }) => path.toLowerCase());
      expect(new Set(paths).size).toBe(paths.length);
      const ids = new Set(program.decls.map(({ id }) => id));
      expect(Object.keys(model.symbols).length + model.suppressed.length).toBe(ids.size);
    }),
    { numRuns: 150 },
  );
}, 60_000);

// -------------------------------------------------------------- against Clang

interface Scope {
  kind: "namespace" | "struct";
  children: Map<string, Scope>;
  /** Numbers that choose the base classes. */
  bases: number[];
}
const tree = fc.letrec<{ node: Scope }>((tie) => ({
  node: fc.record({
    kind: fc.constantFrom("namespace" as const, "struct" as const),
    children: fc.oneof(
      { maxDepth: 3 }, fc.constant(new Map<string, Scope>()),
      fc.uniqueArray(fc.tuple(name, tie("node")), { maxLength: 4, selector: ([id]) => id }).map((entries) => new Map(entries)),
    ),
    bases: fc.array(fc.nat(20), { maxLength: 2 }),
  }),
})).node;
/** `Box::Box` would name a constructor, which Clang doesn't take as a type. */
const path = fc.array(name, { minLength: 1, maxLength: 3 }).filter((names) => names.every((one, i) => one !== names[i - 1]));

/** The tree as C++, with the paths of what is in it. */
function write(root: Scope): { code: string; namespaces: string[]; structs: string[] } {
  const namespaces: string[] = [];
  const structs: string[] = [];
  const visit = (id: string, { kind, children, bases }: Scope, outer: string, isInStruct: boolean): string => {
    const own = `${outer}::${id}`;
    const isStruct = isInStruct || kind === "struct";
    // Earlier ones only, and each once.
    const from = isStruct ? [...new Set(bases.flatMap((i) => structs[i] ?? []))].filter((base) => !own.startsWith(base)) : [];
    if (!isStruct) namespaces.push(own);
    // A member can't have the name of its class.
    const inside = [...children].filter(([child]) => !isStruct || child !== id).map(([child, node]) => visit(child, node, own, isStruct)).join("");
    if (isStruct) structs.push(own);
    return `${isStruct ? "struct" : "namespace"} ${id}${from.length > 0 ? ` : ${from.join(", ")}` : ""} {\n${inside}}${isStruct ? ";" : ""}\n`;
  };
  const code = [...root.children].map(([id, node]) => visit(id, node, "", false)).join("");
  return { code, namespaces, structs };
}

/** What `using p = ...;` refers to, or null if Clang can't tell. */
function clangTarget({ decls, diagnostics }: RawProgram, probe: string): string | null {
  const decl = decls.find((one) => one.name === `p${probe}`);
  if (!decl || diagnostics.some(({ line }) => line === decl.range.line)) return null;
  return decl.type?.findLast((token) => token.kind === "symbol")?.target ?? null;
}

function ourTarget({ symbols }: Model, probe: string): string | null {
  const [node] = Object.values(symbols).find((one) => one.name === `v${probe}`)?.docs?.brief ?? [];
  if (node?.type !== "code") throw new Error(`No comment for v${probe}`);
  return node.ref?.target ?? null;
}

describe("names in comments", () => {
  it("mean what they mean to Clang in the same scope", async () => {
    await fc.assert(
      fc.property(tree, fc.array(fc.tuple(fc.nat(50), fc.nat(50), path), { minLength: 1, maxLength: 6 }), (root, places) => {
        const { code, namespaces, structs } = write(root);
        // At the end, where Clang knows all names, and inside two classes, the outer one with a base.
        const probes = places.map(([i, j, query], n) => {
          const around = namespaces[i % (namespaces.length + 1)];
          const base = structs[j % (structs.length + 1)];
          const text = query.join("::");
          const inside = `struct P${n}${base ? ` : ${base}` : ""} { struct Q {\nusing p${n} = ${text};\n/// \`${text}\`\nstatic int v${n};\n}; };`;
          return around ? `namespace ${around.slice(2)} {\n${inside}\n}` : inside;
        });
        const { program, options } = readSource(`${code}${probes.join("\n")}\n`, { namespaces: ["::"] });
        const model = buildModel(program, options);
        // Clang only takes types here, and we also link namespaces. For a namespace, Clang makes up a class in this line.
        const isType = (id: string | null, n: number): boolean => {
          const line = program.decls.find((decl) => decl.name === `v${n}`)?.range.line ?? 0;
          return id === null || (model.symbols[id]?.kind !== "namespace" && model.symbols[id]?.location.line !== line - 2);
        };
        for (const n of probes.keys()) {
          const ours = ourTarget(model, String(n));
          if (isType(ours, n)) expect(ours, `${code}${probes[n] as string}`).toBe(clangTarget(program, String(n)));
        }
      }),
      { numRuns: 200 },
    );
  }, 60_000);
});
