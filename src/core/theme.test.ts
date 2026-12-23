import { describe, expect, it } from "vitest";
import { parseOptions } from "./options.ts";
import type { VardeOptions } from "./options.ts";
import { contrast, contrastWarnings, parseColor, PRESET_NAMES, resolveTheme, themeCss } from "./theme.ts";

const theme = (input: VardeOptions["theme"]) =>
  resolveTheme(parseOptions({ headers: ["a.hpp"], namespaces: ["a"], theme: input }).theme);
const families = { prose: "P, serif", headings: "H, serif", interface: "I, sans-serif", code: "C, monospace" };

describe("colours", () => {
  it.each([
    ["#fff", [255, 255, 255]],
    ["#8C2F1B", [140, 47, 27]],
    ["rgb(1, 2, 3)", [1, 2, 3]],
    ["rgb(1 2 3)", [1, 2, 3]],
    ["hsl(0 100% 50%)", [255, 0, 0]],
    ["hsl(120deg, 100%, 25%)", [0, 127.5, 0]],
    ["hsl(240, 100%, 50%)", [0, 0, 255]],
  ])("reads %s", (color, rgb) => {
    const parsed = parseColor(color);
    rgb.forEach((value, at) => expect(parsed?.[at]).toBeCloseTo(value));
  });

  it.each(["tomato", "#ffff", "#12345", "rgb(1 2 3 / 50%)", "rgb(10% 2 3)", "rgb(10 2 3%)", "oklch(0.5 0.1 20)"])(
    "does not pretend to know %s",
    (color) => expect(parseColor(color)).toBeNull(),
  );

  it("computes the contrast of WCAG", () => {
    expect(contrast("#000", "#fff")).toBeCloseTo(21);
    expect(contrast("#fff", "#000")).toBeCloseTo(21);
    // The well-known lightest grey that passes on white.
    expect(contrast("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
    expect(contrast("tomato", "#fff")).toBeNull();
    expect(contrast("#fff", "tomato")).toBeNull();
  });
});

describe("presets", () => {
  it.each(PRESET_NAMES)("%s has enough contrast everywhere, light and dark", (preset) => {
    expect(contrastWarnings(theme({ preset }))).toEqual([]);
  });

  it.each(PRESET_NAMES)("%s has a dark version of its own", (preset) => {
    const { light, dark } = theme({ preset });
    for (const name of Object.keys(light) as (keyof typeof light)[]) expect(dark[name]).not.toBe(light[name]);
  });

  it.each(PRESET_NAMES)("%s draws the border of a function more strongly than other lines", (preset) => {
    for (const palette of [theme({ preset }).light, theme({ preset }).dark]) {
      const [boundary, line] = [contrast(palette.boundary, palette.background), contrast(palette.line, palette.background)];
      expect(boundary).toBeGreaterThan(1.5 * (line ?? Infinity));
    }
  });
});

describe("overrides", () => {
  it("replaces single values and keeps the rest", () => {
    const changed = theme({ colors: { light: { accent: "#123456" } }, fonts: { prose: "Lora" }, width: "50rem" });
    const preset = theme({});
    expect(changed).toEqual({
      ...preset,
      light: { ...preset.light, accent: "#123456" },
      fonts: { ...preset.fonts, prose: "Lora" },
      width: "50rem",
    });
  });

  it("makes greys that go with another background or text", () => {
    const { light, dark } = theme({ colors: { light: { background: "#ffffff" }, dark: { text: "#ffffff" } } });
    expect(light.surface).toBe("#eeeeee");
    expect(light.strong).toBe(theme({}).light.strong);
    expect(dark.background).toBe(theme({}).dark.background);
    expect(dark.strong).toBe("#ffffff");
  });

  it("leaves the mixing to the browser for colours that it can't read", () => {
    const { light } = theme({ colors: { light: { background: "oklch(0.98 0.01 90)" } } });
    expect(light.surface).toBe("color-mix(in srgb, #2f2a25 8%, oklch(0.98 0.01 90))");
  });
});

describe("contrast warnings", () => {
  it("names the mode, both colours and the ratio", () => {
    const warnings = contrastWarnings(theme({ colors: { light: { accent: "#e0957f" } } }));
    expect(warnings[0]).toBe(
      "Low contrast in light mode: accent #e0957f on background #fdfcf8 is 2.33:1. Text needs at least 4.5:1.",
    );
    expect(warnings).toHaveLength(3);
  });

  it("says when a colour can't be checked", () => {
    expect(contrastWarnings(theme({ colors: { dark: { accent: "tomato" } } }))).toEqual([
      `Can't check the contrast of the dark accent colour "tomato". Write it as #rrggbb, rgb() or hsl().`,
    ]);
  });
});

describe("themeCss", () => {
  it("makes a variable of each value, for light, dark and the system's choice", () => {
    const css = themeCss(theme({ width: "50rem" }), families);
    expect(css).toContain("--varde-font-prose: P, serif;");
    expect(css).toContain("--varde-width: 50rem;");
    expect(css.match(/--varde-color-accent: #8c2f1b;/g)).toHaveLength(1);
    expect(css.match(/--varde-color-accent: #e0957f;/g)).toHaveLength(2);
    expect(css).toMatch(/:root\[data-theme="dark"\] \{ --varde-color-background: #1c1916;/);
    expect(css).toMatch(/^@layer starlight, varde;/);
  });

  it("puts pictures on the light background in both modes, for lines on a transparent one", () => {
    const css = themeCss(theme({ colors: { light: { background: "#fafafa" } } }), families);
    expect(css.match(/--varde-picture-background: [^;]*;/g)).toEqual(["--varde-picture-background: #fafafa;"]);
  });
});
