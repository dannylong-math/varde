/**
 * Writes a `RawProgram` in the compact form of `test/fixtures/<name>/expected.txt`, which is meant to be written
 * and read by people.
 *
 * Each declaration starts with a line such as `method f::A::go @3-5 private decl`:
 * - its kind, and its qualified name with any specialisation arguments;
 * - the lines that it covers;
 * - what is unusual about it: access other than public, `decl` when it is not a definition, `friend`,
 *   `anonymous`, and `in X` when its parent is not what the name says.
 *
 * Below that are its parts, indented. Parts that it doesn't have are left out:
 * - `=` signature. `{a}` is a link to `a`, `{b -> n::a}` a link whose text is `b`, `$x` a parameter and `@x` a link to
 *   the declaration itself, such as its name. Something that is not in the headers is linked as `{std -> ext}`.
 * - `t` template parameter: kind, name, what introduces it, and `= default`. `...` after the kind means a pack.
 * - `p` parameter: name, type, and `= default`. Unnamed ones have `_`.
 * - `requires`, `returns`, `type`, `attributes` (separated by ` | `), `qualifiers`, `specializes`
 * - `base` access, `virtual`, the type and the class that it leads to
 * - `-` a requirement in a concept, with its lines
 *
 * Before all that, `using` has a using declaration in a class: its name, lines, access, class, text and what it names.
 */
import type { RawDecl, RawProgram, SourceRange, Token } from "../../src/core/raw.ts";

export function compact(program: RawProgram): string {
  const names = new Map(program.decls.map((decl) => [decl.id, fullName(decl)]));
  const nameOf = (id: string): string => names.get(id) ?? "ext";
  const show = (tokens: readonly Token[], own?: string): string =>
    tokens
      .map((token) => {
        if (token.kind === "text") return token.text;
        if (token.kind === "param") return `$${token.text}`;
        if (token.target === own) return `@${token.text}`;
        const target = nameOf(token.target);
        return target === token.text ? `{${target}}` : `{${token.text} -> ${target}}`;
      })
      .join("");
  const optional = (label: string, tokens: readonly Token[] | null): string[] =>
    tokens ? [`${label} ${show(tokens)}`] : [];
  const fallback = (tokens: readonly Token[] | null): string => (tokens ? ` = ${show(tokens)}` : "");

  const blocks = program.decls.map((decl) => {
    const scope = decl.isAnonymous ? decl.qualifiedName : decl.qualifiedName.split("::").slice(0, -1).join("::");
    const parent = decl.parent === null ? "" : nameOf(decl.parent);
    const heading = [
      decl.kind,
      fullName(decl),
      lines(decl.range),
      decl.access === "public" ? "" : decl.access,
      decl.isDefinition ? "" : "decl",
      decl.isFriend ? "friend" : "",
      decl.isAnonymous ? "anonymous" : "",
      parent === scope ? "" : `in ${parent || "(global)"}`,
    ];
    const parts = [
      `= ${show(decl.signature, decl.id)}`,
      ...decl.templateParams.map(
        (p) => `t ${p.kind}${p.isPack ? "..." : ""} ${p.name ?? "_"}: ${show(p.introducer)}${fallback(p.default)}`,
      ),
      ...decl.params.map((p) => `p ${p.name ?? "_"}: ${show(p.type)}${fallback(p.default)}`.trimEnd()),
      ...decl.constraints.map((tokens) => `requires ${show(tokens)}`),
      ...optional("returns", decl.returnType),
      ...optional("type", decl.type),
      ...(decl.attributes.length > 0 ? [`attributes ${decl.attributes.join(" | ")}`] : []),
      ...(decl.qualifiers.length > 0 ? [`qualifiers ${decl.qualifiers.join(" ")}`] : []),
      ...decl.bases.map(({ access, isVirtual, type, target }) =>
        `base ${access}${isVirtual ? " virtual" : ""} ${show(type)} -> ${target === null ? "null" : nameOf(target)}`,
      ),
      ...decl.requirements.map(({ tokens, range }) => `- ${lines(range)} ${show(tokens)}`),
      ...(decl.specializationOf === null ? [] : [`specializes ${nameOf(decl.specializationOf)}`]),
    ];
    return [heading.filter((part) => part !== "").join(" "), ...parts.map((part) => `  ${part}`)].join("\n");
  });
  return [
    ...program.diagnostics.map((d) => `${d.severity} ${d.file}:${d.line}:${d.column} ${d.message}`),
    ...program.unhandled.map((u) => `unhandled ${u.kind} ${u.file}:${u.line}`),
    ...program.usings.map((u) =>
      `using ${u.name}${u.isConstructor ? " (constructors)" : ""} ${lines(u.range)} ${u.access} in ${nameOf(u.parent)}: ${show(u.signature)} -> ${u.targets.map(nameOf).join(", ") || "?"}`),
    ...program.files.flatMap(({ path, skipped }) => skipped.map((s) => `skipped ${path} @${s.startLine}-${s.endLine}`)),
    ...blocks,
  ].join("\n");
}

/** Anonymous ones are called after what they are in, such as `f::A::(union)`. */
const fullName = (decl: RawDecl): string =>
  [decl.qualifiedName, decl.isAnonymous ? `(${decl.kind})` : ""].filter((part) => part !== "").join("::") +
  (decl.specializationArgs ?? "");

const lines = ({ line, endLine }: SourceRange): string => (line === endLine ? `@${line}` : `@${line}-${endLine}`);
