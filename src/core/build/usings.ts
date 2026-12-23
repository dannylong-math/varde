/**
 * Using declarations in classes, such as `using Base::go;`: what each one names, and what its comment says. Clang can't
 * tell the first when the base class depends on a template parameter, as in `using Base<T>::go;`.
 */
import type { Documentation, Using } from "../model.ts";
import type { ResolvedOptions } from "../options.ts";
import type { RawUsing, Token } from "../raw.ts";
import type { Part, UsingPlace } from "./attach.ts";
import { type Entity, hides, textOf } from "./entities.ts";
import type { Lookup } from "./lookup.ts";
import { push } from "./tree.ts";

export interface UsingContext {
  entities: ReadonlyMap<string, Entity>;
  isVisible: (entity: Entity) => boolean;
  lookup: Lookup;
  include: ResolvedOptions["include"];
  clean: (tokens: Token[]) => Token[];
  docsOf: (scope: Entity, parts: readonly Part[]) => Documentation | null;
}

/** By the id of their class, those that neither the options nor `@internal` hide. */
export function shownUsings(all: ReadonlyMap<RawUsing, UsingPlace>, include: ResolvedOptions["include"]): Map<string, RawUsing[]> {
  const usings = new Map<string, RawUsing[]>();
  for (const [using, { parts }] of all) {
    if ((using.access === "public" || include[using.access]) && !parts.some(hides)) push(usings, using.parent, using);
  }
  return usings;
}

/** What the page of a class says about its using declarations. */
export function readUsings(scope: Entity, usings: readonly RawUsing[], places: ReadonlyMap<RawUsing, UsingPlace>, context: UsingContext): Using[] {
  const { entities, isVisible, include, clean, docsOf } = context;
  return usings.flatMap((using): Using[] => {
    const { name, access, isConstructor, signature, range } = using;
    const { parts, section } = places.get(using) as UsingPlace;
    // Clang gives overloads in no useful order.
    const targets = membersOf(scope, using, context).flatMap((id) => entities.get(id) ?? []).filter(isVisible)
      .sort((a, b) => a.main.range.start - b.main.range.start).map(({ id }) => id);
    const docs = docsOf(scope, parts);
    if (!include.undocumented && !docs && targets.length === 0) return [];
    return [{ name, access, isConstructor, signature: clean(signature), targets, docs, section, location: range }];
  });
}

/** Ids of the members, or that of the class whose constructors are inherited, or that of an enum. */
function membersOf(around: Entity, { name, isConstructor, signature, targets }: RawUsing, { entities, lookup }: UsingContext): readonly string[] {
  if (targets.length > 0) return targets;
  const [, written] = /^using\s+enum\b\s*(.+)$/s.exec(textOf(signature)) ?? [];
  if (written !== undefined) {
    const found = lookup.find(written, { scopes: lookup.scopesOf(around), params: new Set(), fallback: [] });
    return found.kind === "symbols" ? found.entities.filter(({ main }) => main.kind === "enum").map(({ id }) => id) : [];
  }
  const last = signature.at(-1) as Token;
  // `Base::Base` ends with the name of the class.
  const scope = isConstructor ? signature : [...signature.slice(0, -1), { ...last, text: last.text.slice(0, -name.length) }];
  const base = classIn(scope, entities);
  if (!base) return [];
  return (isConstructor ? lookup.versionsOf(base) : lookup.membersOf(base, name)).map(({ id }) => id);
}

/** The class that a type such as `a::Box<int>` is, also through aliases. Null for what depends on a parameter, as in `Box<T>::Part`. */
function classIn(type: readonly Token[], entities: ReadonlyMap<string, Entity>, seen: readonly Entity[] = []): Entity | null {
  let depth = 0;
  let found: Entity | null = null;
  for (const token of type) {
    if (token.kind === "text") {
      for (const [text] of token.text.matchAll(/[<>]|\w+/g)) {
        if (text === "<") depth++;
        else if (text === ">") depth--;
        else if (depth === 0) found = null;
      }
    } else if (depth === 0) found = token.kind === "symbol" ? (entities.get(token.target) ?? null) : null;
  }
  if (found?.main.kind !== "type-alias" || seen.includes(found)) return found;
  return classIn(found.main.type as Token[], entities, [...seen, found]);
}
