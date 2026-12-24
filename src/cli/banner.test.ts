import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { largeBanner, smallBanner } from "./banner.ts";

const terminal = (columns: number, depth = 1) => ({ isTTY: true, columns, getColorDepth: () => depth });
const version = () => "1.2.3";
const LARGE = `   ▗▄▖                              █
  ▗▄▄▄▖     █   █   ▀▀▀▄  █▄▀▀  ▄▀▀▀█  ▄▀▀▀▄
 ▗▄▄▄▄▄▖    ▀▄ ▄▀  ▄▀▀▀█  █     █   █  █▀▀▀▀
▗▄▄▄▄▄▄▄▖    ▀▄▀   ▀▄▄▄█  █     ▀▄▄▄█  ▀▄▄▄▄

C++ documentation for Astro · 1.2.3

`;

it("shows the name in large letters, and in one line where those don't fit", () => {
  expect(largeBanner(terminal(80), {}, version)).toBe(LARGE);
  expect(largeBanner(terminal(44), {}, version)).toBe(LARGE);
  expect(largeBanner(terminal(43), {}, version)).toBe("▟▙ varde 1.2.3\n\n");
});

it("names the command in the small one", () => {
  expect(smallBanner(terminal(80), {}, version, "lint")).toBe("▟▙ varde 1.2.3 · lint\n\n");
});

it("colours only the top stone, with what the terminal can show", () => {
  expect(largeBanner(terminal(80, 8), {}, version)).toBe(LARGE.replace("▗▄▖", "\x1b[38;5;209m▗▄▖\x1b[39m"));
  expect(smallBanner(terminal(80, 4), {}, version, "lint")).toBe("\x1b[91m▟▙\x1b[39m varde 1.2.3 · lint\n\n");
});

it("shows nothing outside a terminal or in CI, and doesn't look for the version then", () => {
  const unread = () => { throw new Error("Not needed"); };
  expect(largeBanner({}, {}, unread)).toBe("");
  expect(smallBanner({ isTTY: false }, {}, unread, "doctor")).toBe("");
  expect(largeBanner(terminal(80), { CI: "true" }, unread)).toBe("");
  expect(smallBanner(terminal(80), { CI: "true" }, unread, "lint")).toBe("");
});

it("leaves the output of the command line alone when another program reads it", () => {
  const varde = (...args: string[]) => spawnSync(process.execPath, [fileURLToPath(new URL("main.ts", import.meta.url)), ...args], { encoding: "utf8" });
  expect(varde("--help").stdout).toMatch(/^Usage: varde /);
  expect(varde()).toMatchObject({ status: 2, stdout: "", stderr: expect.stringMatching(/^Usage: varde /) as string });
});
