/** Default values and names of parameters that only another declaration has. */
import type { Param, RawDecl, TemplateParam, Token } from "../raw.ts";
import { textOf } from "./entities.ts";
import type { SourceText } from "./source.ts";

/**
 * Adds them to the declaration that is shown, whose signature gets the default values too: in C++ they count for all
 * declarations, and a reader sees only this one.
 */
export function withDefaults(main: RawDecl, decls: readonly RawDecl[], sources: ReadonlyMap<string, SourceText>): RawDecl {
  const { code } = sources.get(main.range.file) as SourceText;
  const added: { before: string; value: Token[] }[] = [];
  const complete = <T extends Param | TemplateParam>(get: (decl: RawDecl) => readonly T[]): T[] => get(main).map((param, i) => {
    const name = param.name ?? find(decls, (decl) => get(decl)[i]?.name);
    if (param.default) return { ...param, name };
    const from = decls.find((decl) => get(decl)[i]?.default);
    if (!from) return { ...param, name };
    // It can name the parameters before it, which may be called something else here.
    const names = new Map([...from.templateParams.map((one, at) => [one.name, main.templateParams[at]?.name] as const), ...from.params.map((one, at) => [one.name, main.params[at]?.name] as const)]);
    const value = (get(from)[i]?.default as Token[]).map((token): Token => (token.kind === "param" ? { kind: "param", text: names.get(token.text) ?? token.text } : token));
    added.push({ before: squash(code.slice(main.range.start, param.range.end)), value });
    return { ...param, name, default: value };
  });
  const templateParams = complete((decl) => decl.templateParams);
  const params = complete((decl) => decl.params);
  // From the last to the first, so that what comes before stays as it is in the code.
  const signature = added.reduceRight((tokens, { before, value }) => insert(tokens, before, value), main.signature);
  return { ...main, params, templateParams, signature };
}

/** Puts a default value after the part of a signature that is `before` without spaces, if a parameter ends there. */
function insert(signature: Token[], before: string, value: Token[]): Token[] {
  let written = "";
  for (const [i, { text }] of signature.entries()) {
    for (let at = 1; at <= text.length; at++) {
      if (squash(written + text.slice(0, at)) !== before) continue;
      const rest = text.slice(at);
      // A macro can make the parameters, and then there is no place for it.
      if (!/^\s*[,>)]/.test(rest + textOf(signature.slice(i + 1)))) return signature;
      const token = signature[i] as Token;
      return [...signature.slice(0, i), { ...token, text: text.slice(0, at) }, { kind: "text", text: " = " }, ...value, ...(rest === "" ? [] : [{ ...token, text: rest }]), ...signature.slice(i + 1)];
    }
    written += text;
  }
  return signature;
}

const squash = (text: string): string => text.replace(/\s+/g, "");

function find<T>(decls: readonly RawDecl[], get: (decl: RawDecl) => T | null | undefined): T | null {
  for (const decl of decls) {
    const value = get(decl);
    if (value !== null && value !== undefined) return value;
  }
  return null;
}
