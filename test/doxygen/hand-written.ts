/** Helpers for writing a `Model` by hand, and the model of `fixtures/small.hpp`, written by reading that header. */
import type { Block, Documentation, Group, Inline, Model, NamedSection, Symbol } from "../../src/core/model.ts";
import type { Param, SourceRange, Token } from "../../src/core/raw.ts";

export const at = (line: number): SourceRange =>
  ({ file: "small.hpp", start: 0, end: 0, line, column: 1, endLine: line });

export const text = (value: string): Inline => ({ type: "text", text: value });
export const paragraph = (...children: (Inline | string)[]): Block =>
  ({ type: "paragraph", children: children.map((child) => (typeof child === "string" ? text(child) : child)) });

/** Tokens without the white space between them. A name in angle quotes, `‹T›`, is a parameter. */
export const code = (source: string): Token[] =>
  source.split(/\s+/).filter((part) => part !== "").map((part) =>
    part.startsWith("‹") ? { kind: "param", text: part.slice(1, -1) } : { kind: "text", text: part });

export const param = (name: string | null, type: string): Param => ({ name, type: code(type), default: null, range: at(1) });

export const docs = (parts: Partial<Documentation>): Documentation => ({
  brief: [], body: [], params: [], tparams: [], returns: null, retvals: [], throws: [], unit: null, range: at(1), ...parts,
});

export const brief = (value: string): Documentation => docs({ brief: [text(value)] });

export function symbol(parts: Partial<Symbol> & Pick<Symbol, "kind" | "name">): Symbol {
  return {
    id: parts.name, library: "main", specializationArgs: null, qualifiedName: parts.name, parent: null, access: "public",
    signature: [], templateParams: [], constraints: [], params: [], returnType: null, type: null, attributes: [],
    qualifiers: [], bases: [], requirements: [], specializationOf: null, docs: null, location: at(1), include: null, groups: [],
    section: null, isFriend: false, isAnonymous: parts.name === "", ...parts,
  };
}

export const group = (parts: Partial<Group> & Pick<Group, "id" | "title">): Group =>
  ({ docs: null, parents: [], isFamily: false, location: at(1), ...parts });

export const section = (parts: Partial<NamedSection> & Pick<NamedSection, "id" | "title">): NamedSection =>
  ({ docs: null, parent: null, isFamily: false, location: at(1), ...parts });

const byId = <T extends { id: string }>(items: T[]): Record<string, T> =>
  Object.fromEntries(items.map((item) => [item.id, item]));

export const model = (symbols: Symbol[], groups: Group[] = [], sections: NamedSection[] = []): Model => ({
  version: 1, symbols: byId(symbols), groups: byId(groups), namedSections: byId(sections),
  pages: {}, placements: {}, files: {}, suppressed: [], problems: [],
});

export const kelvin = { source: "K", factors: [{ symbol: "K", power: 1 }] };

/** A new copy each time, so that tests can change it. */
export function smallModel(): Model {
  return model(
    [
      symbol({ id: "ns", kind: "namespace", name: "lib" }),
      symbol({
        id: "number", kind: "concept", name: "Number", qualifiedName: "lib::Number", parent: "ns", groups: ["core"],
        templateParams: [{ kind: "type", name: "T", introducer: code("class"), isPack: false, default: null, range: at(9) }],
        docs: brief("A number."),
      }),
      symbol({
        id: "box", kind: "struct", name: "Box", qualifiedName: "lib::Box", specializationArgs: "<int>", parent: "ns",
        docs: docs({
          brief: [text("A box of "), { type: "code", text: "T", ref: null }, text(".")],
          body: [
            paragraph("Holds one value\nwith ", { type: "math", tex: "x > 0" }, "."),
            { type: "note", kind: "note", title: null, children: [paragraph("Not empty.")] },
            { type: "code", lang: "cpp", text: "Box<int> box;\n" },
          ],
        }),
      }),
      symbol({
        id: "get", kind: "method", name: "get", qualifiedName: "lib::Box::get", parent: "box", section: "access",
        signature: code('[[nodiscard]] const int & get ( int ‹i› , const char * = "a<b" ) const & noexcept'),
        qualifiers: ["const", "&"], params: [param("i", "int"), { ...param(null, "const char *"), default: code('"a<b"') }], docs: brief("Reads the value."),
      }),
      symbol({
        id: "T_c", kind: "field", name: "T_c", qualifiedName: "lib::Box::T_c", parent: "box", section: "access",
        docs: docs({ brief: [text("Critical temperature")], unit: kelvin }),
      }),
      symbol({
        id: "pressure", kind: "function", name: "pressure", qualifiedName: "lib::pressure", parent: "ns",
        signature: code("double pressure ( const double * ‹T› , int )"),
        params: [param("T", "const double *"), param(null, "int")],
        docs: docs({
          brief: [text("Pressure.")],
          params: [{ names: ["T", "p"], direction: null, description: [paragraph("State")], unit: kelvin, line: 1 }],
          returns: { description: [paragraph("Result")], unit: { source: "J/(mol K)", factors: [] } },
          throws: [{
            type: "std::logic_error", ref: { query: "std::logic_error", target: null, status: "unresolved" },
            description: [paragraph("When bad.")],
          }],
        }),
      }),
    ],
    [group({ id: "core", title: "Core", docs: brief("The core.") })],
    [section({ id: "access", title: "Access", parent: "box" })],
  );
}
