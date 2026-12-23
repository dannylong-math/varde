/** `ffi.ts` reads some of Clang's memory itself. What it does with a libclang in which that is laid out differently. */
import type * as Koffi from "koffi";
import { expect, it, vi } from "vitest";
import { TranslationUnit } from "./ffi.ts";
import { openClang } from "./locate.ts";

const other = vi.hoisted(() => ({ tokens: false, positions: false }));

vi.mock("koffi", async (importOriginal) => {
  const { default: koffi } = await importOriginal<typeof Koffi>();
  return {
    default: {
      ...koffi,
      view: (pointer: unknown, length: number) => (other.tokens ? new ArrayBuffer(length) : koffi.view(pointer, length)),
      load(path: string) {
        const library = koffi.load(path);
        return {
          func(name: string, result: never, args: never) {
            const native = library.func(name, result, args) as (...values: unknown[]) => unknown;
            if (name !== "clang_getFileLocation") return native;
            return (...values: unknown[]) => {
              const value = native(...values);
              // The position then no longer fits the offset.
              const offset = values[4] as Uint32Array | null;
              if (other.positions && offset) offset[0] = (offset[0] as number) + 1;
              return value;
            };
          },
        };
      },
    },
  };
});

const FILE = "/varde/test.hpp";
const TEXT = '// é\nint a = 1; const char *b = "\\n";\n#define F(x) x\n';

/** Asks for the tokens twice, because the first question decides how the rest is answered. */
function read(): { all: string[]; last: string[]; macro: string[] } {
  const { library, resourceDir } = openClang();
  return library.parse({ file: FILE, args: ["-xc++", "-resource-dir", resourceDir], unsaved: { [FILE]: TEXT } }, (unit) => {
    const cursors = unit.children(unit.root());
    const macro = cursors.find((cursor) => unit.spelling(cursor) === "F");
    if (macro) unit.location(macro);
    other.positions = false;
    const text = (start: number): string[] =>
      unit.tokens({ file: FILE, start, end: Buffer.byteLength(TEXT) }).map((token) => `${token.kind} ${token.text} ${token.start}-${token.end}`);
    return { all: text(0), last: text(TEXT.indexOf("#") + 1), macro: macro ? unit.tokensOf(macro).map((token) => token.text) : [] };
  });
}

it("gives the same tokens when Clang's memory is laid out differently", () => {
  const expected = read();
  expect(expected.all.slice(0, 3)).toEqual(["comment // é 0-5", "keyword int 6-9", "identifier a 10-11"]);
  expect(expected.all).toHaveLength(20);
  expect(expected.last[0]).toMatch(/^punctuation #/);
  expect(expected.macro).toEqual(["F", "(", "x", ")", "x"]);

  const ask = vi.spyOn(TranslationUnit.prototype, "tokens");
  other.tokens = true;
  expect(read()).toEqual(expected);
  other.tokens = false;
  other.positions = true;
  expect(read()).toEqual(expected);
  expect(ask).toHaveBeenCalledTimes(4);
});
