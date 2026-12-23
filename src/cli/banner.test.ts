import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { largeBanner, smallBanner } from "./banner.ts";

const terminal = (columns: number, depth = 1) => ({ isTTY: true, columns, getColorDepth: () => depth });
const LARGE = `   ▗▄▖                              █
  ▗▄▄▄▖     █   █   ▀▀▀▄  █▄▀▀  ▄▀▀▀█  ▄▀▀▀▄
 ▗▄▄▄▄▄▖    ▀▄ ▄▀  ▄▀▀▀█  █     █   █  █▀▀▀▀
▗▄▄▄▄▄▄▄▖    ▀▄▀   ▀▄▄▄█  █     ▀▄▄▄█  ▀▄▄▄▄

C++ documentation for Astro · 1.2.3

`;

it("shows the name in large letters, and in one line where those don't fit", () => {
  expect(largeBanner(terminal(80), "1.2.3")).toBe(LARGE);
  expect(largeBanner(terminal(44), "1.2.3")).toBe(LARGE);
  expect(largeBanner(terminal(43), "1.2.3")).toBe("▟▙ varde 1.2.3\n\n");
});

it("names the command in the small one", () => {
  expect(smallBanner(terminal(80), "1.2.3", "lint")).toBe("▟▙ varde 1.2.3 · lint\n\n");
});

it("colours only the top stone, with what the terminal can show", () => {
  expect(largeBanner(terminal(80, 8), "1.2.3")).toBe(LARGE.replace("▗▄▖", "\x1b[38;5;209m▗▄▖\x1b[39m"));
  expect(smallBanner(terminal(80, 4), "1.2.3", "lint")).toBe("\x1b[91m▟▙\x1b[39m varde 1.2.3 · lint\n\n");
});

it("shows nothing outside a terminal", () => {
  expect(largeBanner({}, "1.2.3")).toBe("");
  expect(smallBanner({ isTTY: false }, "1.2.3", "doctor")).toBe("");
});

it("leaves the output of the command line alone when another program reads it", () => {
  const varde = (...args: string[]) => spawnSync(process.execPath, [fileURLToPath(new URL("main.ts", import.meta.url)), ...args], { encoding: "utf8" });
  expect(varde("--help").stdout).toMatch(/^Usage: varde /);
  expect(varde()).toMatchObject({ status: 2, stdout: "", stderr: expect.stringMatching(/^Usage: varde /) as string });
});
