import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../..", import.meta.url));

/** All CSS colour names, apart from `transparent` and `currentColor`. */
const NAMES =
  "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen".split(" ");

/** The CSS declarations in a style sheet or component: `<style>` elements and `style` attributes. */
function declarations(path: string, source: string): string[] {
  const css = path.endsWith(".css")
    ? source
    : [
        ...[...source.matchAll(/<style[^>]*>([^]*?)<\/style>/g)].map((match) => match[1]),
        ...[...source.matchAll(/\sstyle=(?:"([^"]*)"|'([^']*)'|\{([^}]*)\})/g)].map((match) => match[1] ?? match[2] ?? match[3]),
      ].join(";");
  return css
    .replace(/\/\*[^]*?\*\//g, "")
    .split(/[;{}]/)
    .map((part) => part.trim())
    .filter((part) => /^[`"']?-*[a-zA-Z-]+["']?\s*:/.test(part));
}

/** SPEC.md section 9.3: components use only variables for colours and fonts. */
function literals(path: string, source: string): string[] {
  return declarations(path, source).filter((declaration) => {
    const [, property = "", value = ""] = /^[`"']?([\w-]+)["']?\s*:\s*([^]*)$/.exec(declaration) ?? [];
    // Names of variables, such as `--sl-color-white`, are not colours.
    const plain = value.replace(/--[\w-]+/g, "").toLowerCase();
    const isColor =
      /#[\da-f]{3,8}\b|\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/.test(plain) ||
      (plain.match(/[a-z]+/g) ?? []).some((word) => NAMES.includes(word));
    const isFont = /^(font|font-family|fontFamily)$/.test(property) && !/^(var\(\s*\)|inherit)$/.test(plain.trim());
    return isColor || isFont;
  });
}

describe("colours and fonts in components", () => {
  const files = globSync("src/{astro,starlight}/**/*.{astro,css}", { cwd: root });

  it("finds the components and style sheets", () => {
    expect(files).toEqual(expect.arrayContaining(["src/astro/components/varde.css", "src/starlight/starlight.css", "src/astro/components/ApiPage.astro"]));
  });

  it.each(files)("%s has only variables", (file) => {
    expect(literals(file, readFileSync(`${root}${file}`, "utf8"))).toEqual([]);
  });

  it.each([
    ["a.css", "a { color: #fff; }"],
    ["a.css", "a { border: 1px solid Tomato; }"],
    ["a.css", "a { background: linear-gradient(rgb(1 2 3), transparent); }"],
    ["a.css", "@media print { a { --varde-mine: oklch(0.5 0.1 20) } }"],
    ["a.css", 'a { font-family: "Inter", sans-serif; }'],
    ["a.css", "a { font: 1rem Inter; }"],
    ["a.astro", "<style>a { color: red; }</style>"],
    ["a.astro", '<p style="color: red">'],
    ["a.astro", '<p style={{ color: "red" }}>'],
    ["a.astro", '<p style={{ fontFamily: "Inter" }}>'],
  ])("would find the literal in %s: %s", (file, source) => {
    expect(literals(file, source)).toHaveLength(1);
  });
});
