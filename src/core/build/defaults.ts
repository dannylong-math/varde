/** Default values and names of parameters that only another declaration has. */
import type { Param, RawDecl, TemplateParam, Token } from "../raw.ts";
import { textOf } from "./entities.ts";
import type { SourceText } from "./source.ts";

/**
 * Adds them to the declaration that is shown, whose signature gets the default values too: in C++ they count for all
 * declarations, and a reader sees only this one. A signature doesn't get one that would name something it doesn't have.
 * @param outer The template parameters of the classes around `main`.
 */
export function withDefaults(main: RawDecl, decls: readonly RawDecl[], outer: ReadonlySet<string>, sources: ReadonlyMap<string, SourceText>): RawDecl {
  const { code } = sources.get(main.range.file) as SourceText;
  const own = new Set([...main.templateParams, ...main.params].map(({ name }) => name));
  // A definition outside its class has the names of `outer` only in its signature.
  const around = new Set([...outer, ...main.signature.flatMap(({ kind, text }) => (kind === "param" ? [text] : []))].filter((name) => !own.has(name)));
  const added: { count: number; value: Token[] }[] = [];
  const complete = <T extends Param | TemplateParam>(get: (decl: RawDecl) => readonly T[]): T[] => get(main).map((param, i) => {
    const name = param.name ?? find(decls, (decl) => get(decl)[i]?.name);
    if (param.default) return { ...param, name };
    const from = decls.find((decl) => get(decl)[i]?.default);
    if (!from) return { ...param, name };
    // It can name the parameters before it, which may be called something else here.
    const names = new Map([...from.templateParams.map((one, at) => [one.name, main.templateParams[at]?.name] as const), ...from.params.map((one, at) => [one.name, main.params[at]?.name] as const)]);
    const given = get(from)[i]?.default as Token[];
    const value = given.map((token): Token => (token.kind === "param" ? { kind: "param", text: names.get(token.text) ?? token.text } : token));
    const isClear = given.every(({ kind, text }) => kind !== "param" || names.has(text) || around.has(text));
    if (isClear) added.push({ count: code.slice(main.range.start, param.range.end).replace(/\s+/g, "").length, value });
    return { ...param, name, default: value };
  });
  const templateParams = complete((decl) => decl.templateParams);
  const params = complete((decl) => decl.params);
  // From the last to the first, so that what comes before stays as it is in the code.
  const signature = added.reduceRight((tokens, { count, value }) => insert(tokens, count, value), main.signature);
  return { ...main, params, templateParams, signature };
}

/** Puts a default value after the part of a signature that has `count` characters without spaces, if a parameter ends there. */
function insert(signature: Token[], count: number, value: Token[]): Token[] {
  const text = textOf(signature);
  let at = 0;
  for (let left = count; left > 0 && at < text.length; at++) if (/\S/.test(text.charAt(at))) left--;
  // A macro can make the parameters, and then there is no place for it.
  if (!/^\s*[,>)]/.test(text.slice(at))) return signature;
  let start = 0;
  return signature.flatMap((token) => {
    const split = at - start;
    start += token.text.length;
    if (split <= 0 || split > token.text.length) return [token];
    const [before, after] = [token.text.slice(0, split), token.text.slice(split)].map((part): Token => ({ ...token, text: part })) as [Token, Token];
    return [before, { kind: "text", text: " = " }, ...value, ...(after.text === "" ? [] : [after])];
  });
}

function find<T>(decls: readonly RawDecl[], get: (decl: RawDecl) => T | null | undefined): T | null {
  for (const decl of decls) {
    const value = get(decl);
    if (value !== null && value !== undefined) return value;
  }
  return null;
}
