/** Formulas as HTML. The check of the comments and the pages both use this, so that they agree. */
import katex from "katex";

/** Links, images and HTML in formulas are not allowed. Left to itself, KaTeX drops them without an error. */
const trust = ({ command }: { command: string }): boolean => {
  throw new Error(`${command} is not allowed in formulas`);
};

export type Formula = { html: string; error: null } | { html: null; error: string };

export function renderFormula(tex: string, displayMode: boolean, macros: Record<string, string> = {}): Formula {
  try {
    // KaTeX adds the definitions in a formula to `macros`, so each formula gets its own copy.
    const html = katex.renderToString(tex, { displayMode, throwOnError: true, strict: "ignore", trust, macros: { ...macros } });
    return { html, error: null };
  } catch (error) {
    // `message` also has the position and a piece of the formula.
    const { message, rawMessage = message } = error as Error & { rawMessage?: string };
    return { html: null, error: `KaTeX can't read this formula: ${rawMessage}` };
  }
}
