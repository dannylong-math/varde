import { expect, it, vi } from "vitest";
import { loadLibclang } from "./ffi.ts";
import { openClang } from "./locate.ts";

/** What libclang gives out and must get back, by the function that releases it. */
const held = vi.hoisted(() => new Map<string, unknown[]>());
const calls = vi.hoisted(() => new Map<string, number>());

// Puts bookkeeping between `ffi.ts` and libclang: each release must match something that was given out.
vi.mock("koffi", async (importOriginal) => {
  type Native = (...args: unknown[]) => unknown;
  type Library = { func: (name: string, result: unknown, args: unknown[]) => Native };
  type Koffi = { load: (path: string) => Library; alloc: Native; free: Native };
  const { default: koffi } = await importOriginal<{ default: Koffi }>();
  let string: unknown;

  const take = (release: string, value: unknown): void => {
    held.set(release, [...(held.get(release) ?? []), value]);
    calls.set(release, (calls.get(release) ?? 0) + 1);
  };
  const giveBack = (release: string, value: unknown): void => {
    const values = held.get(release) ?? [];
    const index = values.findIndex((other) => JSON.stringify(other, plain) === JSON.stringify(value, plain));
    if (index < 0) throw new Error(`${release} was given something that is not held`);
    values.splice(index, 1);
  };
  const plain = (_: string, value: unknown): unknown => (typeof value === "bigint" ? String(value) : value);

  const GIVES: Record<string, string> = {
    clang_createIndex: "clang_disposeIndex",
    clang_getDiagnosticSetFromTU: "clang_disposeDiagnosticSet",
    clang_getDiagnosticInSet: "clang_disposeDiagnostic",
    clang_getAllSkippedRanges: "clang_disposeSourceRangeList",
  };
  const load = (path: string): Library => {
    const library = koffi.load(path);
    return {
      func(name, result, args) {
        const native = library.func(name, result, args);
        if (name === "clang_getCString") string = args[0];
        return (...values) => {
          if (name === "clang_disposeTokens") giveBack(name, values[1]);
          else if (name.startsWith("clang_dispose")) giveBack(name, values[0]);
          const value = native(...values);
          const release = result === string ? "clang_disposeString" : GIVES[name];
          if (release) take(release, value);
          const out = name === "clang_tokenize" ? values[2] : name === "clang_parseTranslationUnit2" ? values[7] : null;
          const pointer = (out as unknown[] | null)?.[0];
          if (pointer) take(name === "clang_tokenize" ? "clang_disposeTokens" : "clang_disposeTranslationUnit", pointer);
          return value;
        };
      },
    };
  };
  const alloc: Native = (...args) => {
    const pointer = koffi.alloc(...args);
    take("free", pointer);
    return pointer;
  };
  const free: Native = (pointer) => {
    giveBack("free", pointer);
    return koffi.free(pointer);
  };
  return { default: { ...koffi, load, alloc, free } };
});

const FILE = "/varde/test.hpp";
const TEXT = "#if 0\n#endif\nint f(int);\nint x = f();\nint y = x;\n";
const everything = [
  "clang_disposeDiagnostic",
  "clang_disposeDiagnosticSet",
  "clang_disposeIndex",
  "clang_disposeSourceRangeList",
  "clang_disposeString",
  "clang_disposeTokens",
  "clang_disposeTranslationUnit",
  "free",
];

it("gives everything back to libclang", () => {
  const { library, resourceDir } = openClang();
  // The same object as in the product, only with the bookkeeping in between.
  expect(loadLibclang(library.path)).toBe(library);
  const args = ["-xc++", "-resource-dir", resourceDir];
  library.parse({ file: FILE, args, unsaved: { [FILE]: TEXT } }, (unit) => {
    for (const cursor of unit.children(unit.root())) {
      const type = unit.type(cursor);
      unit.kind(cursor);
      unit.spelling(cursor);
      unit.displayName(cursor);
      unit.usr(cursor);
      unit.extent(cursor);
      if (type) unit.typeSpelling(type);
    }
    expect(unit.diagnostics()[0]?.notes).toHaveLength(1);
    expect(unit.skippedRanges().get(FILE)).toHaveLength(1);
    expect(unit.tokens({ file: FILE, start: 0, end: TEXT.length }, { annotate: true }).length).toBeGreaterThan(10);
    unit.tokens({ file: FILE, start: TEXT.length, end: TEXT.length });
    expect(held.get("clang_disposeTranslationUnit")).toHaveLength(1);
  });
  expect(() => library.parse({ file: "/no/such/file.cpp", args }, () => null)).toThrow("Cannot parse");
  expect(() =>
    library.parse({ file: FILE, args, unsaved: { [FILE]: TEXT } }, () => {
      throw new Error("from the callback");
    }),
  ).toThrow("from the callback");

  expect([...calls.keys()].sort()).toEqual(everything);
  expect(Object.fromEntries([...held].map(([release, values]) => [release, values.length]))).toEqual(
    Object.fromEntries(everything.map((release) => [release, 0])),
  );
});
