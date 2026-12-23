/** The rules of SPEC.md section 10.1 that need the finished symbols. The others are found on the way. */
import type { Documentation, Problem, RuleName, SuppressionRule } from "../model.ts";
import type { ResolvedOptions } from "../options.ts";
import type { RawProgram } from "../raw.ts";
import type { Position } from "../comments/scan.ts";
import { renderFormula } from "../math.ts";
import type { DocsEntry } from "../comments/parse.ts";
import type { Part } from "./attach.ts";
import { type Entity, isCallable, isTag, textOf } from "./entities.ts";
import { type SourceText, startOf } from "./source.ts";
import { visitDocs } from "./tree.ts";

type Report = (rule: RuleName, message: string, suggestion: string | null, file: string, position: Pick<Position, "line" | "column">) => void;

function collect(check: (report: Report) => void): Problem[] {
  const problems: Problem[] = [];
  check((rule, message, suggestion, file, { line, column }) =>
    problems.push({ rule, severity: "warning", message, suggestion, file, line, column }));
  return problems;
}

/** What Clang and the reader reported, and code that they did not see. */
export function checkReading({ diagnostics, unhandled }: RawProgram, sources: readonly SourceText[]): Problem[] {
  const problems: Problem[] = diagnostics.map(({ severity, message, file, line, column, suggestion }) => ({
    rule: "clang-error", severity: severity === "warning" ? "warning" : "error", message, file, line, column,
    suggestion: suggestion ?? adviseExclusion(message, sources) ?? (severity === "warning" ? "Correct the code, or turn off the warning in `compile.arguments`" : "Correct the code or the `compile` options, because types may be wrong until then"),
  }));
  for (const { kind, file, line, column } of unhandled) {
    problems.push({
      rule: "unhandled-declaration", severity: "error", file, line, column,
      message: `This declaration is not documented, because varde does not know the kind ${kind}`,
      suggestion: "Report it to varde. Until it can, leave this header out with `exclude`, or hide the declaration with #ifndef and a macro from `compile.defines`",
    });
  }
  const skipped = collect((report) => {
    for (const source of sources) {
      const { path, skipped: ranges } = source;
      for (const { startLine, endLine, comments } of ranges) {
        const [first] = comments;
        if (!first) continue;
        const many = comments.length === 1 ? "a documentation comment" : `${comments.length} documentation comments`;
        const lines = startLine === endLine ? `line ${startLine}, which contains` : `lines ${startLine} to ${endLine}, which contain`;
        const { condition, words } = source.conditionBefore(startLine);
        report("skipped-code", `The preprocessor skips ${lines} ${many}, because of ${words}`, adviseSkipped(condition), path, startOf(first));
      }
    }
  });
  return [...problems, ...skipped];
}

/** All headers are read one after the other, so one that undefines a macro, and does not define it, takes it from the rest. */
function adviseExclusion(message: string, sources: readonly SourceText[]): string | null {
  const name = /^(?:unknown type name|use of undeclared identifier) '(\w+)'/.exec(message)?.[1];
  if (name === undefined) return null;
  const has = (directive: string, { uncommented }: SourceText): boolean => new RegExp(`^[ \\t]*#[ \\t]*${directive}[ \\t]+${name}\\b`, "m").test(uncommented);
  const found = sources.find((source) => has("undef", source) && !has("define", source));
  return found ? `${found.path} undefines the macro ${name} for all headers that are read after it. Add it to \`exclude\` if it is meant for that` : null;
}

/** Set by compilers, or for a platform. C++ reserves names with `__`, or `_` and a capital, for them. */
const FOREIGN = /\b(?:\w*__\w*|_[A-Z]\w*|WIN32|WIN64|WINAPI_FAMILY|NOMINMAX|unix|linux|ANDROID)\b/;

function adviseSkipped(condition: string): string {
  if (FOREIGN.test(condition)) return "Describe this elsewhere, or write an ordinary comment with //: the condition depends on the compiler, the platform or the standard";
  const macro = /^#(?:ifdef\s+|if\s+(?:defined\s*)?\(?\s*)([A-Za-z_]\w*)\s*\)?$/.exec(condition)?.[1];
  if (macro !== undefined) return `Define ${macro} in \`compile.defines\` to document this code`;
  return "Choose `compile.defines` so that the condition holds, or write an ordinary comment with //";
}

/** Formulas that KaTeX can't read. */
export function checkMath(entries: Iterable<DocsEntry>, sources: ReadonlyMap<string, SourceText>, macros: Record<string, string>): Problem[] {
  const check = (docs: Documentation, range: DocsEntry["range"], report: Report): void => {
    const formula = (tex: string, displayMode: boolean): void => {
      const { error } = renderFormula(tex, displayMode, macros);
      if (error === null) return;
      const line = tex.split("\n").find((one) => !one.startsWith("\\begin{")) ?? "";
      const { file } = range;
      report("math-invalid", error, "Correct the formula, or define its commands in `math.macros`", file,
        (sources.get(file) as SourceText).find(range, line));
    };
    visitDocs(docs, {
      inline: (node) => {
        if (node.type === "math") formula(node.tex, false);
      },
      block: (node) => {
        if (node.type === "math") formula(node.tex, true);
      },
    });
  };
  return collect((report) => {
    for (const { docs, range } of entries) if (docs) check(docs, range, report);
  });
}

/** Whether the comments fit the parameters and results. */
export function checkParams(entity: Entity, docs: Documentation | null, sources: ReadonlyMap<string, SourceText>): Problem[] {
  return collect((report) => {
    for (const part of entity.parts) checkNames(entity, part, sources, report);
    if (docs) checkComplete(entity, docs, report);
  });
}

function checkNames(entity: Entity, { entry, names: own }: Part, sources: ReadonlyMap<string, SourceText>, report: Report): void {
  if (!entry.docs) return;
  const { docs } = entry;
  const { kind, qualifiedName, params } = entity.main;
  const isVariadic = params.some(({ type }) => textOf(type) === "...");
  // A variable or an alias may stand for a function, whose parameters are only in its type.
  const hasParams = isCallable(kind) || isTag(kind) || kind === "concept" || kind === "namespace";
  const roles = [
    { list: hasParams ? docs.params : [], names: entity.params, shown: own?.params, what: "parameter" },
    { list: docs.tparams, names: entity.tparams, shown: own?.tparams, what: "template parameter" },
  ];
  for (const { list, names, shown, what } of roles) {
    const described = list.flatMap((param) => param.names);
    const left = [...names].filter((name) => !described.includes(name));
    for (const { names: written, line } of list) {
      for (const name of written) {
        if (names.has(name) || shown?.has(name) || (name === "..." && isVariadic)) continue;
        const { file } = docs.range;
        const source = sources.get(file) as SourceText;
        const position = source.findFrom(docs.range, line, name);
        const suggestion = left.length === 1 ? `Did you mean ${left[0] as string}?` : `Correct the name, or remove the description`;
        report("param-mismatch", `${qualifiedName} has no ${what} ${name}`, suggestion, file, position);
      }
    }
  }
}

function checkComplete(entity: Entity, docs: Documentation, report: Report): void {
  const { main, decls } = entity;
  if (!isCallable(main.kind) || main.kind === "macro" || main.kind === "deduction-guide") return;
  // For these, there is seldom anything to say.
  if (main.attributes.some((attribute) => /^= (?:default|delete)/.test(attribute))) return;
  const described = new Set(docs.params.flatMap(({ names }) => names));
  // A name that does not fit has been reported, and probably means one of these.
  const isMisnamed = [...described].some((name) => name !== "..." && !entity.params.has(name));
  const missing = main.params.flatMap(({ name }, i) => {
    const names = decls.flatMap((decl) => decl.params[i]?.name ?? []);
    return isMisnamed || name === null || names.some((one) => described.has(one)) ? [] : [name];
  });
  const result = textOf(main.returnType ?? []);
  // Nothing says whether `auto` is `void`.
  const hasResult = main.kind !== "conversion" && !["", "void", "auto", "decltype(auto)"].includes(result);
  const hasNoResult = hasResult && !docs.returns && docs.retvals.length === 0;
  const parts = [
    ...(missing.length > 0 ? [`the parameter${missing.length > 1 ? "s" : ""} ${missing.join(", ")}`] : []),
    ...(hasNoResult ? ["the return value"] : []),
  ];
  const commands = [...(missing.length > 0 ? ["@param"] : []), ...(hasNoResult ? ["@return"] : [])];
  if (parts.length === 0) return;
  report("param-missing", `The comment of ${main.qualifiedName} does not describe ${parts.join(" and ")}`, `Add ${commands.join(" and ")}`, docs.range.file, docs.range);
}

/** Public symbols without documentation. An overload is covered by the documentation of another one. */
export function checkUndocumented(
  entities: ReadonlyMap<string, Entity>, rules: ReadonlyMap<string, SuppressionRule>, { lint }: Pick<ResolvedOptions, "lint">,
): Problem[] {
  if (!lint.undocumented) return [];
  const isShown = ({ id }: Entity): boolean => !rules.has(id);
  const covered = new Set([...entities.values()].filter((entity) => isShown(entity) && entity.isDocumented).map(({ main }) => main.qualifiedName));
  return collect((report) => {
    for (const { id, main, location } of entities.values()) {
      const rule = rules.get(id);
      const isCounted = !main.isAnonymous && main.access === "public" && !["namespace", "enumerator"].includes(main.kind) &&
        !main.attributes.some((attribute) => /^= (?:default|delete)/.test(attribute));
      if (!isCounted || (rule !== undefined && rule !== "undocumented") || covered.has(main.qualifiedName)) continue;
      report("undocumented", `${main.qualifiedName} has no documentation`, "Add a comment with /// before it", location.file, location);
    }
  });
}

/** By place: first what has none, then the files in the given order, then files that are not configured. */
export function sortProblems(problems: readonly Problem[], paths: readonly string[]): Problem[] {
  const order = new Map(paths.map((path, i) => [path, i]));
  const rank = ({ file }: Problem): number => (file === null ? -1 : (order.get(file) ?? order.size));
  return problems.toSorted((a, b) => rank(a) - rank(b) || a.line - b.line || a.column - b.column);
}
