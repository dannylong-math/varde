import { describe, expect, it } from "vitest";
import { isNothingText, isPragmaText } from "./syntax.ts";

const split = (code: string): string[] => code.match(/\w+|"[^"]*"|[^\s\w"]/g) ?? [];

describe("macros that say nothing to a reader", () => {
  it.each([
    "", "export", "__declspec(dllexport)", "__declspec(dllimport)", "__attribute__((dllexport))", '__attribute__((visibility("default")))',
    '__attribute__((__visibility__("hidden")))', '[[gnu::visibility("default")]]', "export __declspec(dllexport)",
  ])("are nothing or for the linker: %s", (code) => {
    expect(isNothingText(split(code))).toBe(true);
  });

  it.each(["[[nodiscard]]", "inline", "static", "(1)", "1", '__attribute__((deprecated("visibility")))', "__declspec(noinline)", "export struct"])("say something: %s", (code) => {
    expect(isNothingText(split(code))).toBe(false);
  });

  it("or are pragmas", () => {
    expect(isPragmaText(split('_Pragma("a") _Pragma("b")'))).toBe(true);
    expect(["", '_Pragma("a") int', "inline"].filter((code) => isPragmaText(split(code)))).toEqual([]);
  });
});
