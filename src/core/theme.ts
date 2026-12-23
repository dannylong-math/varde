/**
 * The theme settings of SPEC.md section 9.3: presets, overrides, CSS variables and the contrast check.
 *
 * This is the only place in `src` with literal colours and font names. Components use the variables.
 */
import type { ResolvedOptions } from "./options.ts";

export type ThemeOptions = ResolvedOptions["theme"];
export type PresetName = ThemeOptions["preset"];

/** The colours of one mode, light or dark. Each one is also a CSS variable, such as `--varde-color-accent`. */
export interface Palette {
  background: string;
  /** Header bars and other quiet areas. */
  surface: string;
  /** Behind signatures, examples and inline code. */
  code: string;
  text: string;
  /** Headings and names. */
  strong: string;
  /** Captions and other secondary text. */
  muted: string;
  accent: string;
  /** Thin lines between rows. */
  line: string;
  /** The border around a function: clearly stronger than `line`. */
  boundary: string;
  /** Warnings, and things that are deprecated. */
  warning: string;
  "syntax-comment": string;
  "syntax-keyword": string;
  "syntax-string": string;
  "syntax-constant": string;
  "syntax-function": string;
}

export const FONT_ROLES = ["prose", "headings", "interface", "code"] as const;
export type FontRole = (typeof FONT_ROLES)[number];

export interface Theme {
  light: Palette;
  dark: Palette;
  /** Names as in the options, without fallbacks. */
  fonts: Record<FontRole, string>;
  width: string;
  /** Size and line height of running text. Serif faces look smaller than sans-serif ones at the same size. */
  size: string;
  leading: string;
}

const PRESETS: Record<PresetName, Theme> = {
  // Warm paper and ink.
  article: {
    light: {
      background: "#fdfcf8",
      surface: "#f0eadf",
      code: "#f7f3eb",
      text: "#2f2a25",
      strong: "#1b1714",
      muted: "#6a6056",
      accent: "#8c2f1b",
      line: "#e2dacb",
      boundary: "#b5a78f",
      warning: "#8a5200",
      "syntax-comment": "#6e6558",
      "syntax-keyword": "#8c2f1b",
      "syntax-string": "#4a6428",
      "syntax-constant": "#7d4e06",
      "syntax-function": "#2c5470",
    },
    dark: {
      background: "#1c1916",
      surface: "#2e2923",
      code: "#24201c",
      text: "#d8d0c4",
      strong: "#f4eee4",
      muted: "#a89d8e",
      accent: "#e0957f",
      line: "#3a342d",
      boundary: "#6b6053",
      warning: "#dfab5a",
      "syntax-comment": "#a09585",
      "syntax-keyword": "#e0957f",
      "syntax-string": "#acc286",
      "syntax-constant": "#dfb273",
      "syntax-function": "#94bcd6",
    },
    fonts: { prose: "Source Serif 4", headings: "Source Serif 4", interface: "Inter", code: "JetBrains Mono" },
    width: "46rem",
    size: "1.0625rem",
    leading: "1.6",
  },
  // The same layout on white.
  neutral: {
    light: {
      background: "#ffffff",
      surface: "#f0f0f0",
      code: "#f7f7f7",
      text: "#2b2b2b",
      strong: "#111111",
      muted: "#636363",
      accent: "#1c4f94",
      line: "#e0e0e0",
      boundary: "#a8a8a8",
      warning: "#8a5200",
      "syntax-comment": "#696969",
      "syntax-keyword": "#1c4f94",
      "syntax-string": "#3d6630",
      "syntax-constant": "#7d4e06",
      "syntax-function": "#6b3a86",
    },
    dark: {
      background: "#191919",
      surface: "#2a2a2a",
      code: "#212121",
      text: "#d3d3d3",
      strong: "#f5f5f5",
      muted: "#a0a0a0",
      accent: "#8fb9ee",
      line: "#363636",
      boundary: "#666666",
      warning: "#dfab5a",
      "syntax-comment": "#9a9a9a",
      "syntax-keyword": "#8fb9ee",
      "syntax-string": "#a5c79a",
      "syntax-constant": "#dfb273",
      "syntax-function": "#cba6e0",
    },
    fonts: { prose: "Source Serif 4", headings: "Source Serif 4", interface: "Inter", code: "JetBrains Mono" },
    width: "46rem",
    size: "1.0625rem",
    leading: "1.6",
  },
  // Cool grey and sans-serif.
  slate: {
    light: {
      background: "#f7f9fb",
      surface: "#e4eaf0",
      code: "#eef2f6",
      text: "#2a3642",
      strong: "#121c26",
      muted: "#556472",
      accent: "#0a6272",
      line: "#d5dde5",
      boundary: "#94a5b5",
      warning: "#865100",
      "syntax-comment": "#5a6977",
      "syntax-keyword": "#0a6272",
      "syntax-string": "#416329",
      "syntax-constant": "#7d4e06",
      "syntax-function": "#4a4d9b",
    },
    dark: {
      background: "#141b22",
      surface: "#23303b",
      code: "#1a242d",
      text: "#c9d3dc",
      strong: "#eff4f8",
      muted: "#94a5b4",
      accent: "#6fc3d2",
      line: "#2d3a46",
      boundary: "#5b6e7f",
      warning: "#dfab5a",
      "syntax-comment": "#8b9dac",
      "syntax-keyword": "#6fc3d2",
      "syntax-string": "#a5c79a",
      "syntax-constant": "#dfb273",
      "syntax-function": "#b0b4f0",
    },
    fonts: { prose: "IBM Plex Sans", headings: "IBM Plex Sans", interface: "IBM Plex Sans", code: "IBM Plex Mono" },
    width: "46rem",
    size: "1rem",
    leading: "1.625",
  },
};

export const PRESET_NAMES = Object.keys(PRESETS) as PresetName[];

// ---------------------------------------------------------------- colours

type Rgb = readonly [number, number, number];

/** Reads `#rgb`, `#rrggbb`, `rgb()` and `hsl()`. Null for anything else, and for colours that one can see through. */
export function parseColor(color: string): Rgb | null {
  const hex = /^#([\da-f]{3}){1,2}$/i.test(color.trim()) ? color.trim().slice(1) : null;
  if (hex) {
    const digits = hex.length === 3 ? hex.replace(/./g, "$&$&") : hex;
    return [0, 2, 4].map((at) => parseInt(digits.slice(at, at + 2), 16)) as unknown as Rgb;
  }
  const call = /^(rgb|hsl)a?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)(%?)[\s,]+([\d.]+)(%?)\s*\)$/i.exec(color.trim());
  if (!call) return null;
  const [a, b, c] = [Number(call[2]), Number(call[3]), Number(call[5])];
  if (call[1]?.toLowerCase() === "rgb") return call[4] || call[6] ? null : [a, b, c];
  const [saturation, lightness] = [b / 100, c / 100];
  const channel = (n: number) => {
    const k = (n + a / 30) % 12;
    return 255 * (lightness - saturation * Math.min(lightness, 1 - lightness) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [channel(0), channel(8), channel(4)];
}

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((value) => {
    const part = value / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  }) as unknown as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The contrast ratio of WCAG 2, from 1 to 21; null when it can't be computed. */
export function contrast(first: string, second: string): number | null {
  const [a, b] = [parseColor(first), parseColor(second)];
  if (!a || !b) return null;
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

/** `percent` of `color` on `background`. */
function mix(background: string, color: string, percent: number): string {
  const [from, to] = [parseColor(background), parseColor(color)];
  if (!from || !to) return `color-mix(in srgb, ${color} ${percent}%, ${background})`;
  const channel = (at: 0 | 1 | 2) =>
    Math.round(from[at] + ((to[at] - from[at]) * percent) / 100).toString(16).padStart(2, "0");
  return `#${channel(0)}${channel(1)}${channel(2)}`;
}

// ---------------------------------------------------------------- settings

/** Someone's own background or text colour also needs greys that go with it; those of the preset may not. */
function override(preset: Palette, colors: ThemeOptions["colors"]["light"]): Palette {
  const palette = { ...preset, accent: colors.accent ?? preset.accent };
  if (colors.background === undefined && colors.text === undefined) return palette;
  const background = colors.background ?? preset.background;
  const text = colors.text ?? preset.text;
  return {
    ...palette,
    background,
    text,
    strong: colors.text ?? preset.strong,
    surface: mix(background, text, 8),
    code: mix(background, text, 4),
    muted: mix(background, text, 75),
    line: mix(background, text, 14),
    boundary: mix(background, text, 38),
  };
}

/** The preset with the user's own values in place. */
export function resolveTheme(options: ThemeOptions): Theme {
  const preset = PRESETS[options.preset];
  const font = (role: FontRole) => options.fonts[role] ?? preset.fonts[role];
  return {
    ...preset,
    light: override(preset.light, options.colors.light),
    dark: override(preset.dark, options.colors.dark),
    fonts: { prose: font("prose"), headings: font("headings"), interface: font("interface"), code: font("code") },
    width: options.width ?? preset.width,
  };
}

const TEXT_COLORS = [
  "text", "strong", "muted", "accent", "warning", "syntax-comment", "syntax-keyword", "syntax-string",
  "syntax-constant", "syntax-function",
] as const;
const MINIMUM = 4.5;

/** One message for each pair of a text colour and a background that is hard to read, or that can't be checked. */
export function contrastWarnings(theme: Theme): string[] {
  const messages: string[] = [];
  for (const mode of ["light", "dark"] as const) {
    const palette = theme[mode];
    const unreadable = (["background", "text", "accent"] as const).filter((name) => !parseColor(palette[name]));
    for (const name of unreadable) {
      messages.push(
        `Can't check the contrast of the ${mode} ${name} colour "${palette[name]}". Write it as #rrggbb, rgb() or hsl().`,
      );
    }
    for (const name of TEXT_COLORS) {
      for (const behind of ["background", "surface", "code"] as const) {
        // Code is never on a header bar.
        if (name.startsWith("syntax-") && behind === "surface") continue;
        const ratio = contrast(palette[name], palette[behind]);
        if (ratio === null || ratio >= MINIMUM) continue;
        messages.push(
          `Low contrast in ${mode} mode: ${name} ${palette[name]} on ${behind} ${palette[behind]} is ` +
            `${ratio.toFixed(2)}:1. Text needs at least ${MINIMUM}:1.`,
        );
      }
    }
  }
  return messages;
}

function declarations(palette: Palette): string {
  return Object.entries(palette).map(([name, value]) => `--varde-color-${name}: ${value as string};`).join(" ");
}

/**
 * The style sheet with all variables. `families` are the complete `font-family` values.
 *
 * It is in a cascade layer, so that any ordinary rule of the site wins. Naming Starlight's layer first puts it
 * below this one, whichever file is loaded first; without Starlight that does nothing.
 */
export function themeCss(theme: Theme, families: Record<FontRole, string>): string {
  const fonts = FONT_ROLES.map((role) => `--varde-font-${role}: ${families[role]};`).join(" ");
  return `@layer starlight, varde;
@layer varde {
  :root { ${fonts} --varde-width: ${theme.width}; --varde-size: ${theme.size}; --varde-leading: ${theme.leading}; --varde-picture-background: ${theme.light.background}; }
  :root { ${declarations(theme.light)} color-scheme: light; }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme]) { ${declarations(theme.dark)} color-scheme: dark; }
  }
  :root[data-theme="dark"] { ${declarations(theme.dark)} color-scheme: dark; }
}
`;
}
