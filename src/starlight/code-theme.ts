/** Themes for the code blocks of hand-written pages, with the colours of the theme settings. */
import { parseColor } from "../core/theme.ts";
import type { Palette, Theme } from "../core/theme.ts";

interface CodeTheme {
  name: string;
  type: "light" | "dark";
  colors: Record<string, string>;
  tokenColors: { scope: string[]; settings: { foreground: string } }[];
}

function codeTheme(type: "light" | "dark", palette: Palette): CodeTheme {
  const token = (color: string, scope: string[]) => ({ scope, settings: { foreground: color } });
  return {
    name: `varde-${type}`,
    type,
    colors: { "editor.background": palette.code, "editor.foreground": palette.text },
    tokenColors: [
      token(palette["syntax-comment"], ["comment"]),
      token(palette["syntax-keyword"], ["keyword", "storage", "keyword.operator"]),
      token(palette["syntax-string"], ["string"]),
      token(palette["syntax-constant"], ["constant", "support.constant"]),
      token(palette["syntax-function"], ["entity.name", "support.function", "support.type"]),
    ],
  };
}

/** Dark and light, in the order that Starlight has them. Null when Expressive Code can't read one of the colours. */
export function codeThemes(theme: Theme): CodeTheme[] | null {
  const isReadable = [theme.dark, theme.light].every(({ code, text }) => parseColor(code) && parseColor(text));
  return isReadable ? [codeTheme("dark", theme.dark), codeTheme("light", theme.light)] : null;
}
