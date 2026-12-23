/**
 * The name of the tool, for people at a terminal. Programs that read the output, such as CI, never get it.
 * `main.ts` shows it before it knows whether Node is new enough. So this file must not import anything.
 */

/** What is used of `process.stdout` or `process.stderr`; outside a terminal they have none of it. */
export interface Terminal {
  isTTY?: boolean;
  columns?: number;
  /** Bits per colour: 1 is none. Node also looks at NO_COLOR and FORCE_COLOR here. */
  getColorDepth?: () => number;
}

/** The logo: a cairn, `varde` in Norwegian. `docs/logo` has it as pictures. */
const TOP_STONE = "▗▄▖";
const LARGE = [
  `   ${TOP_STONE}                              █`,
  "  ▗▄▄▄▖     █   █   ▀▀▀▄  █▄▀▀  ▄▀▀▀█  ▄▀▀▀▄",
  " ▗▄▄▄▄▄▖    ▀▄ ▄▀  ▄▀▀▀█  █     █   █  █▀▀▀▀",
  "▗▄▄▄▄▄▄▄▖    ▀▄▀   ▀▄▄▄█  █     ▀▄▄▄█  ▀▄▄▄▄",
];
const WIDTH = Math.max(...LARGE.map((line) => line.length));

/** For the help text. */
export function largeBanner(terminal: Terminal, version: string): string {
  if (!terminal.isTTY) return "";
  if ((terminal.columns ?? 80) < WIDTH) return `${orange(terminal, "▟▙")} varde ${version}\n\n`;
  return `${LARGE.join("\n").replace(TOP_STONE, orange(terminal, TOP_STONE))}\n\nC++ documentation for Astro · ${version}\n\n`;
}

/** For commands that people run often: one line. */
export function smallBanner(terminal: Terminal, version: string, command: string): string {
  return terminal.isTTY ? `${orange(terminal, "▟▙")} varde ${version} · ${command}\n\n` : "";
}

function orange(terminal: Terminal, text: string): string {
  const depth = terminal.getColorDepth?.() ?? 1;
  if (depth === 1) return text;
  // With only 16 colours, bright red is the nearest.
  return `\x1b[${depth >= 8 ? "38;5;209" : "91"}m${text}\x1b[39m`;
}
