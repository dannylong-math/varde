import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { LibclangError, loadLibclang } from "./ffi.ts";
import type { Cursor, ParseRequest, TranslationUnit } from "./ffi.ts";
import { openClang } from "./locate.ts";

const { library, resourceDir } = openClang();
const FILE = "/varde/test.hpp";

/** Parses `text` as C++23 and requires that there are no errors, unless `errors` is set. */
function parse<T>(
  text: string,
  use: (unit: TranslationUnit) => T,
  { errors = false, ...request }: Partial<ParseRequest> & { errors?: boolean } = {},
): T {
  const args = ["-xc++", "-std=c++23", "-resource-dir", resourceDir];
  return library.parse({ file: FILE, args, unsaved: { [FILE]: text }, ...request }, (unit) => {
    if (!errors) expect(unit.diagnostics()).toEqual([]);
    return use(unit);
  });
}

/** All cursors below `from`, in source order, leaving out built-in macros. */
function walk(unit: TranslationUnit, from: Cursor = unit.root()): Cursor[] {
  return unit
    .children(from)
    .filter((cursor) => unit.location(cursor).file !== null)
    .flatMap((cursor) => [cursor, ...walk(unit, cursor)]);
}

/** The first cursor with this kind and spelling. */
function find(unit: TranslationUnit, kind: string, spelling?: string): Cursor {
  const all = walk(unit);
  const found = all.find((c) => unit.kind(c) === kind && (spelling === undefined || unit.spelling(c) === spelling));
  if (!found) throw new Error(`No ${kind} ${spelling}; there are ${all.map((c) => unit.kind(c)).join(", ")}`);
  return found;
}

/** Asserts that there is a value, and returns it. */
function some<T>(value: T | null): T {
  expect(value).not.toBeNull();
  return value as T;
}

describe("loading", () => {
  it("reports the version", () => {
    expect(library.version).toMatch(/clang version \d+\.\d+/);
    expect(library.major).toBeGreaterThanOrEqual(18);
  });

  // CI sets these, so that a job can't quietly test another version or runtime than its name says.
  it("runs with the version and the runtime that CI wants", () => {
    const { VARDE_EXPECT_CLANG: clang, VARDE_EXPECT_RUNTIME: runtime } = process.env;
    if (clang) expect(library.major).toBe(Number(clang));
    if (runtime) expect(process.versions.bun ? "bun" : "node").toBe(runtime);
  });

  it("loads each path once", () => {
    expect(loadLibclang(library.path)).toBe(library);
  });

  it("throws when the library can't be loaded", () => {
    expect(() => loadLibclang("/no/such/libclang.so")).toThrow(LibclangError);
  });
});

describe("parsing", () => {
  it("lists the declarations of a snippet", () => {
    const text = `
      namespace shop {
        /// A thing.
        template <typename T> struct Item { T price; };
        template <typename T> concept Priced = requires(T t) { t.price; };
        template <Priced T> double total(const T& item);
        enum class Size { small, large };
      }`;
    const declarations = parse(text, (unit) => {
      const namespace = find(unit, "Namespace", "shop");
      return unit.children(namespace).map((c) => `${unit.kind(c)} ${unit.spelling(c)}`);
    });
    expect(declarations).toEqual([
      "ClassTemplate Item",
      "ConceptDecl Priced",
      "FunctionTemplate total",
      "EnumDecl Size",
    ]);
  });

  it("visits thousands of cursors at any depth", () => {
    const depth = 200;
    const wide = Array.from({ length: 5000 }, (_, i) => `int f${i}(int a);`).join("\n");
    const deep = "namespace n { ".repeat(depth) + "int x;" + " }".repeat(depth);
    const kinds = parse(`${wide}\n${deep}`, (unit) => walk(unit).map((c) => unit.kind(c)));
    expect(kinds.filter((kind) => kind === "FunctionDecl")).toHaveLength(5000);
    expect(kinds.filter((kind) => kind === "ParmDecl")).toHaveLength(5000);
    expect(kinds.filter((kind) => kind === "Namespace")).toHaveLength(depth);
  });

  it("can parse again and again", () => {
    for (let i = 0; i < 50; i++) {
      expect(parse(`int a${i};`, (unit) => walk(unit).map((c) => unit.spelling(c)))).toEqual([`a${i}`]);
    }
  });

  it("allows one translation unit inside another", () => {
    const names = parse("int outer;", (outer) => {
      const inner = parse("int inner;", (unit) => unit.spelling(find(unit, "VarDecl")));
      return [inner, outer.spelling(find(outer, "VarDecl"))];
    });
    expect(names).toEqual(["inner", "outer"]);
  });

  it("refuses to use a translation unit after its memory is released", () => {
    const { unit, root } = parse("int a;", (unit) => ({ unit, root: unit.root() }));
    expect(() => unit.root()).toThrow("already been released");
    expect(() => unit.children(root)).toThrow("already been released");
    expect(() => unit.spelling(root)).toThrow("already been released");
  });

  it("refuses cursors and types of another translation unit, which would crash Node", () => {
    const old = parse("struct A {} a;", (unit) => {
      const cursor = find(unit, "VarDecl");
      return { cursor, type: some(unit.type(cursor)) };
    });
    parse("struct A {} a;", (unit) => {
      expect(() => unit.spelling(old.cursor)).toThrow("another translation unit");
      expect(() => unit.children(old.cursor)).toThrow("another translation unit");
      expect(() => unit.equal(unit.root(), old.cursor)).toThrow("another translation unit");
      expect(() => unit.is(old.cursor, "definition")).toThrow("another translation unit");
      expect(() => unit.typeSpelling(old.type)).toThrow("another translation unit");
    });
  });

  it("releases the memory when the callback throws", () => {
    let leaked: TranslationUnit | undefined;
    const run = (): void =>
      parse("int a;", (unit) => {
        leaked = unit;
        throw new Error("from the callback");
      });
    expect(run).toThrow("from the callback");
    expect(() => leaked?.root()).toThrow(LibclangError);
  });

  it("throws when Clang can't start on the file", () => {
    expect(() => library.parse({ file: "/no/such/file.cpp", args: [] }, () => null)).toThrow(LibclangError);
  });

  it("can leave out macros and keep function bodies", () => {
    const text = "#define M 1\ninline int f() { int local = 2; return local; }";
    const names = (request: Partial<ParseRequest>): string[] =>
      parse(text, (unit) => walk(unit).map((c) => unit.kind(c)), request);
    expect(names({})).toContain("macro definition");
    expect(names({ preprocessing: false })).not.toContain("macro definition");
    expect(names({})).toContain("VarDecl");
    expect(names({ skipFunctionBodies: true })).not.toContain("VarDecl");
  });
});

describe("cursors", () => {
  it("gives names and stable identifiers", () => {
    parse("namespace n { int f(int a, double b); }", (unit) => {
      const f = find(unit, "FunctionDecl");
      expect(unit.spelling(f)).toBe("f");
      expect(unit.displayName(f)).toBe("f(int, double)");
      expect(unit.usr(f)).toBe("c:@N@n@F@f#I#d#");
      expect(unit.parameters(f).map((p) => unit.spelling(p))).toEqual(["a", "b"]);
      expect(unit.parameters(find(unit, "Namespace"))).toEqual([]);
    });
  });

  it("follows relations between declarations", () => {
    const text = `
      struct S { void m(); friend void g(S); };
      void S::m() {}
      extern int v; int v = 1;
      using Alias = S;
      struct Forward;`;
    parse(text, (unit) => {
      const s = find(unit, "StructDecl", "S");
      const root = unit.root();
      const methods = walk(unit).filter((c) => unit.kind(c) === "CXXMethod");
      const [inside, outside] = methods as [Cursor, Cursor];
      expect(methods).toHaveLength(2);
      expect(unit.equal(some(unit.semanticParent(outside)), s)).toBe(true);
      expect(unit.equal(some(unit.lexicalParent(outside)), root)).toBe(true);
      expect(unit.equal(some(unit.definition(inside)), outside)).toBe(true);
      expect(unit.equal(some(unit.canonical(outside)), inside)).toBe(true);
      expect(unit.equal(inside, outside)).toBe(false);
      expect(unit.definition(find(unit, "StructDecl", "Forward"))).toBeNull();
      expect(unit.semanticParent(root)).toBeNull();

      const friend = find(unit, "FunctionDecl", "g");
      expect(unit.equal(some(unit.semanticParent(friend)), root)).toBe(true);
      expect(unit.equal(some(unit.lexicalParent(friend)), s)).toBe(true);

      const reference = unit.children(find(unit, "TypeAliasDecl")).find((c) => unit.kind(c) === "TypeRef");
      expect(unit.equal(some(unit.referenced(some(reference ?? null))), s)).toBe(true);
    });
  });

  it("describes templates", () => {
    const text = `
      template <typename T, int N> struct Box {};
      template <typename T> class Box<T, 1> {};
      template <> struct Box<int, 2> {};
      template <typename T> T twice(T a);
      template <typename T> auto call(T a) { return twice(a); }`;
    parse(text, (unit) => {
      const primary = find(unit, "ClassTemplate");
      const partial = find(unit, "ClassTemplatePartialSpecialization");
      const full = find(unit, "StructDecl");
      expect(unit.templateKind(primary)).toBe("StructDecl");
      expect(unit.templateKind(partial)).toBe("ClassDecl");
      expect(unit.templateKind(full)).toBeNull();
      expect(unit.templateKind(find(unit, "FunctionTemplate"))).toBe("FunctionDecl");
      expect(unit.equal(some(unit.specializedTemplate(partial)), primary)).toBe(true);
      expect(unit.equal(some(unit.specializedTemplate(full)), primary)).toBe(true);
      expect(unit.specializedTemplate(primary)).toBeNull();
      expect(unit.displayName(full)).toBe("Box<int, 2>");

      // `twice(a)` depends on T, so Clang lists candidates instead of choosing one.
      const candidates = unit.overloads(find(unit, "OverloadedDeclRef"));
      expect(candidates.map((c) => unit.displayName(c))).toEqual(["twice(T)"]);
      expect(unit.overloads(primary)).toEqual([]);
    });
  });

  it("resolves the concept in a constraint", () => {
    const text = "namespace a { template <class T> concept C = true; }\ntemplate <a::C T> void f(T);";
    parse(text, (unit) => {
      const concept = find(unit, "ConceptDecl");
      const reference = walk(unit, find(unit, "FunctionTemplate")).find((c) => {
        const target = unit.referenced(c);
        return target !== null && unit.kind(target) === "ConceptDecl";
      });
      expect(unit.equal(some(unit.referenced(some(reference ?? null))), concept)).toBe(true);
    });
  });

  it("gives access, storage and exception specification", () => {
    const text = `
      class A {
        int hidden;
      protected:
        int kept;
      public:
        int open;
        static int shared;
      };
      extern int e; static int s = 0; int plain;
      void safe() noexcept; void depends() noexcept(sizeof(int) == 4); void any();`;
    parse(text, (unit) => {
      const access = (name: string): unknown => unit.access(find(unit, "FieldDecl", name));
      expect([access("hidden"), access("kept"), access("open")]).toEqual(["private", "protected", "public"]);
      expect(unit.access(find(unit, "ClassDecl"))).toBeNull();
      const storage = (name: string): unknown => unit.storageClass(find(unit, "VarDecl", name));
      expect([storage("e"), storage("s"), storage("plain")]).toEqual(["extern", "static", null]);
      const throws = (name: string): unknown => unit.exceptionSpec(find(unit, "FunctionDecl", name));
      expect([throws("safe"), throws("depends"), throws("any")]).toEqual(["noexcept", "noexcept(...)", "none"]);
      expect(unit.exceptionSpec(find(unit, "ClassDecl"))).toBeNull();
    });
  });

  it("answers yes-or-no questions", () => {
    const text = `
      #define CALL(x) x
      #define PLAIN 1
      inline namespace v1 {}
      namespace {}
      struct Base {};
      struct S : virtual Base {
        explicit S(int);
        S(const S&) = default;
        S& operator=(const S&) = delete;
        static void st();
        virtual void pure() const = 0;
        mutable int m;
        int bits : 3;
        union { int u; };
      };
      enum class Scoped { a }; enum Loose { b };
      inline int inl() { return 1; }
      int printf(const char*, ...);`;
    parse(text, (unit) => {
      const is = (kind: string, name: string | undefined, predicate: Parameters<TranslationUnit["is"]>[1]): boolean =>
        unit.is(find(unit, kind, name), predicate);
      expect(is("macro definition", "CALL", "functionLikeMacro")).toBe(true);
      expect(is("macro definition", "PLAIN", "functionLikeMacro")).toBe(false);
      expect(is("macro definition", "PLAIN", "builtinMacro")).toBe(false);
      expect(is("Namespace", "v1", "inlineNamespace")).toBe(true);
      expect(is("Namespace", "v1", "anonymous")).toBe(false);
      const namespaces = walk(unit).filter((c) => unit.kind(c) === "Namespace");
      expect(namespaces.map((c) => unit.is(c, "anonymous"))).toEqual([false, true]);
      expect(is("StructDecl", "S", "definition")).toBe(true);
      expect(is("StructDecl", "S", "abstract")).toBe(true);
      expect(is("StructDecl", "Base", "abstract")).toBe(false);
      expect(is("C++ base class specifier", undefined, "virtualBase")).toBe(true);
      const constructors = walk(unit).filter((c) => unit.kind(c) === "CXXConstructor");
      expect(constructors.map((c) => unit.is(c, "explicit"))).toEqual([true, false]);
      expect(constructors.map((c) => unit.is(c, "defaulted"))).toEqual([false, true]);
      expect(is("CXXMethod", "operator=", "deleted")).toBe(true);
      expect(is("CXXMethod", "st", "static")).toBe(true);
      expect(is("CXXMethod", "st", "virtual")).toBe(false);
      expect(is("CXXMethod", "pure", "virtual")).toBe(true);
      expect(is("CXXMethod", "pure", "pureVirtual")).toBe(true);
      expect(is("CXXMethod", "pure", "const")).toBe(true);
      expect(is("FieldDecl", "m", "mutable")).toBe(true);
      expect(is("FieldDecl", "bits", "bitField")).toBe(true);
      expect(is("UnionDecl", undefined, "anonymousRecord")).toBe(true);
      expect(is("EnumDecl", "Scoped", "scopedEnum")).toBe(true);
      expect(is("EnumDecl", "Loose", "scopedEnum")).toBe(false);
      expect(is("FunctionDecl", "inl", "inline")).toBe(true);
      expect(is("FunctionDecl", "printf", "variadic")).toBe(true);
    });
  });

  it("gives enum values of any size", () => {
    const text = `
      enum class U8 : unsigned char { a = 255 };
      using Word = unsigned;
      enum class U32 : Word { b = 0xFFFFFFFF };
      enum U64 { c = 0xFFFFFFFFFFFFFFFF };
      enum class Yes : bool { d = true };
      enum Loose { e = 0xFFFFFFFF };`;
    parse(text, (unit) => {
      const value = (name: string): bigint => unit.enumValue(find(unit, "EnumConstantDecl", name));
      expect(["a", "b", "c", "d", "e"].map(value)).toEqual([255n, 2n ** 32n - 1n, 2n ** 64n - 1n, 1n, 2n ** 32n - 1n]);
    });
    parse("enum E : long long { a = -9223372036854775807LL - 1, b = 7 };", (unit) => {
      expect(unit.enumValue(find(unit, "EnumConstantDecl", "a"))).toBe(-(2n ** 63n));
      expect(unit.enumValue(find(unit, "EnumConstantDecl", "b"))).toBe(7n);
      expect(unit.typeSpelling(some(unit.enumIntegerType(find(unit, "EnumDecl"))))).toBe("long long");
    });
  });
});

describe("types", () => {
  it("removes the wrapper around a type, and nothing else", () => {
    const text = `
      namespace n { struct A {}; using C = const A; }
      using a = const n::A; using b = const n::C; using c = n::C; using d = n::A; using e = const n::A*;
      using f = const int;`;
    parse(text, (unit) => {
      const describe = (name: string): unknown => {
        const type = unit.unwrapped(some(unit.aliasedType(find(unit, "TypeAliasDecl", name))));
        const declaration = unit.typeDeclaration(type);
        return [
          unit.typeKind(type),
          unit.typeSpelling(type),
          unit.isConst(type),
          unit.typeSpelling(unit.canonicalType(type)),
          declaration && unit.spelling(declaration),
        ];
      };
      expect(["a", "b", "c", "d", "e", "f"].map(describe)).toEqual([
        ["Record", "const n::A", true, "const n::A", "A"],
        ["Typedef", "const n::C", true, "const n::A", "C"],
        ["Typedef", "n::C", false, "const n::A", "C"],
        ["Record", "n::A", false, "n::A", "A"],
        ["Pointer", "const n::A *", false, "const n::A *", null],
        ["Int", "const int", true, "const int", null],
      ]);
    });
  });

  it("takes types apart", () => {
    const text = `
      template <typename T, int N> struct Box {};
      using B = Box<const int, 3>;
      int f(const B& b, int (&&array)[4]) noexcept;
      struct S { void left() &; void right() &&; void none(); };
      using Function = void(int, char);
      using Named = struct S;`;
    parse(text, (unit) => {
      const f = find(unit, "FunctionDecl");
      expect(unit.typeSpelling(some(unit.resultType(f)))).toBe("int");
      const [b, array] = unit.parameters(f).map((p) => some(unit.type(p))) as [never, never];
      expect(unit.typeKind(b)).toBe("LValueReference");
      const pointee = some(unit.pointee(b));
      expect(unit.typeSpelling(pointee)).toBe("const B");
      expect(unit.isConst(pointee)).toBe(true);
      expect(unit.isConst(b)).toBe(false);
      expect(unit.pointee(pointee)).toBeNull();
      expect(unit.spelling(some(unit.typeDeclaration(pointee)))).toBe("B");
      expect(unit.typeDeclaration(some(unit.resultType(f)))).toBeNull();
      expect(unit.typeSpelling(some(unit.elementType(some(unit.pointee(array)))))).toBe("int");
      expect(unit.elementType(pointee)).toBeNull();

      const aliased = some(unit.aliasedType(find(unit, "TypeAliasDecl", "B")));
      expect(unit.typeSpelling(aliased)).toBe("Box<const int, 3>");
      const [first, second] = unit.templateArguments(aliased);
      expect(unit.typeSpelling(some(first ?? null))).toBe("const int");
      expect(second).toBeNull();
      expect(unit.templateArguments(b)).toEqual([]);
      expect(unit.typeSpelling(unit.canonicalType(pointee))).toBe("const Box<const int, 3>");

      const type = some(unit.aliasedType(find(unit, "TypeAliasDecl", "Function")));
      expect(unit.typeSpelling(some(unit.functionResult(type)))).toBe("void");
      expect(unit.functionArguments(type).map((t) => unit.typeSpelling(t))).toEqual(["int", "char"]);
      expect(unit.functionArguments(b)).toEqual([]);
      expect(unit.functionResult(b)).toBeNull();

      const qualifier = (name: string): unknown => unit.refQualifier(some(unit.type(find(unit, "CXXMethod", name))));
      expect([qualifier("left"), qualifier("right"), qualifier("none")]).toEqual(["&", "&&", null]);
      expect(unit.type(unit.root())).toBeNull();

      // LLVM 18 wraps this type and LLVM 22 does not.
      const named = some(unit.aliasedType(find(unit, "TypeAliasDecl", "Named")));
      expect(unit.typeKind(unit.unwrapped(named))).toBe("Record");
      expect(unit.typeKind(unit.unwrapped(some(unit.resultType(f))))).toBe("Int");
    });
  });
});

it("tells the parts of a declaration from declarations", () => {
  parse("struct A {}; [[deprecated]] A a = A{};", (unit) => {
    const a = find(unit, "VarDecl");
    expect(unit.isPart(a)).toBe(false);
    const parts = unit.children(a);
    expect(parts.map((part) => unit.kind(part))).toContain("TypeRef");
    expect(parts.length).toBeGreaterThanOrEqual(3);
    for (const part of parts) expect(unit.isPart(part)).toBe(true);
  });
});

describe("locations and tokens", () => {
  it("counts bytes, not characters", () => {
    const text = "/* é */ int é_a;";
    parse(text, (unit) => {
      const variable = find(unit, "VarDecl");
      const start = Buffer.from(text).indexOf("int");
      expect(unit.extent(variable)).toEqual({
        start: { file: FILE, offset: start },
        end: { file: FILE, offset: start + 8 },
      });
      expect(unit.location(variable).offset).toBe(start + 4);
      expect(unit.nameExtent(variable).start.offset).toBe(start + 4);
      expect(unit.nameExtent(variable).end.offset).toBe(start + 8);
      expect(unit.isInSystemHeader(variable)).toBe(false);
      expect(unit.location(unit.root()).file).toBeNull();
    });
  });

  it("knows two places for a name that comes from a macro", () => {
    const text = "#define DECLARE(name) int name; int fixed;\nDECLARE(abc)";
    parse(text, (unit) => {
      const offsets = (name: string): number[] => {
        const cursor = find(unit, "VarDecl", name);
        return (["expansion", "file"] as const).map((mode) => unit.location(cursor, mode).offset);
      };
      const use = text.lastIndexOf("DECLARE");
      expect(offsets("abc")).toEqual([use, text.indexOf("abc")]);
      expect(offsets("fixed")).toEqual([use, use]);
    });
  });

  it("splits a range into tokens", () => {
    const text = "int a = 1; // é\nint b;";
    const end = Buffer.from(text).indexOf("\nint b");
    parse(text, (unit) => {
      const tokens = unit.tokens({ file: FILE, start: 0, end });
      expect(tokens.map(({ kind, text }) => [kind, text])).toEqual([
        ["keyword", "int"],
        ["identifier", "a"],
        ["punctuation", "="],
        ["literal", "1"],
        ["punctuation", ";"],
        ["comment", "// é"],
      ]);
      expect(tokens.every((token) => token.cursor === null)).toBe(true);
      expect(tokens[5]?.end).toBe(end);
      // The token that starts just after the range is not part of it.
      expect(unit.tokens({ file: FILE, start: 0, end: 4 }).map((token) => token.text)).toEqual(["int"]);
      expect(unit.tokens({ file: FILE, start: text.length + 1, end: text.length + 1 })).toEqual([]);
      expect(() => unit.tokens({ file: "/other.hpp", start: 0, end: 1 })).toThrow("not part of this");
    });
  });

  it("gives the tokens of a macro, also from a file on the disk, but none for one that is built in", () => {
    const file = join(mkdtempSync(join(tmpdir(), "varde-")), "a.hpp");
    writeFileSync(file, "#define ONE 1\n");
    try {
      const texts = library.parse({ file, args: ["-xc++", "-resource-dir", resourceDir] }, (unit) =>
        ["ONE", "__cplusplus"].map((name) => unit.tokensOf(some(unit.children(unit.root()).find((cursor) => unit.spelling(cursor) === name) ?? null)).map(({ text }) => text)));
      expect(texts).toEqual([["ONE", "1"], []]);
    } finally {
      rmSync(dirname(file), { recursive: true });
    }
  });

  it("gives the whole range of a token that goes on after a backslash", () => {
    const text = "int lo\\\nng_name = 1;";
    parse(text, (unit) => {
      const token = unit.tokens({ file: FILE, start: 0, end: text.length })[1];
      expect(token).toMatchObject({ text: "long_name", start: 4, end: text.indexOf(" =") });
    });
  });

  it("finds what each token refers to", () => {
    const text = "namespace n { struct A {}; }\nn::A make(n::A in);";
    parse(text, (unit) => {
      const { start, end } = unit.extent(find(unit, "FunctionDecl"));
      const tokens = unit.tokens({ file: FILE, start: start.offset, end: end.offset }, { annotate: true });
      const targets = tokens.map(({ text, cursor }) => {
        const target = unit.referenced(some(cursor));
        return [text, target && unit.usr(target)];
      });
      expect(targets.filter(([text]) => text === "n" || text === "A" || text === "in")).toEqual([
        ["n", "c:@N@n"],
        ["A", "c:@N@n@S@A"],
        ["n", "c:@N@n"],
        ["A", "c:@N@n@S@A"],
        ["in", expect.stringContaining("@in")],
      ]);
    });
  });

  it("lists what the preprocessor skipped", () => {
    const text = "#if 0\nint a;\n#endif\nint b;\n";
    parse(text, (unit) => {
      expect(unit.skippedRanges()).toEqual(new Map([[FILE, [{ file: FILE, start: 0, end: text.indexOf("endif") + 5 }]]]));
    });
    parse("int b;\n", (unit) => {
      expect(unit.skippedRanges()).toEqual(new Map());
    });
  });

  it("follows includes and recognises system headers", () => {
    parse("#include <stddef.h>\nsize_t n;", (unit) => {
      const path = `${resourceDir}/include/stddef.h`;
      expect(unit.includedFile(find(unit, "inclusion directive", "stddef.h"))).toBe(path);
      const size = walk(unit).find((c) => unit.spelling(c) === "size_t");
      expect(unit.isInSystemHeader(some(size ?? null))).toBe(true);
    });
  });
});

describe("diagnostics", () => {
  it("gives severity, place, flag and notes", () => {
    parse(
      "int f(int);\nint x = f();",
      (unit) => {
        expect(unit.diagnostics()).toHaveLength(1);
        expect(unit.diagnostics()[0]).toMatchObject({
          severity: "error",
          message: "no matching function for call to 'f'",
          location: { file: FILE, line: 2, column: 9 },
          option: "",
          notes: [{ severity: "note", location: { line: 1 } }],
        });
      },
      { errors: true },
    );
    parse(
      "int g() { }",
      (unit) => {
        expect(unit.diagnostics()).toMatchObject([{ severity: "warning", option: "-Wreturn-type", notes: [] }]);
      },
      { errors: true },
    );
  });

  it("reports every error, however many there are", () => {
    const text = Array.from({ length: 60 }, (_, i) => `Unknown${i} a${i};`).join("\n");
    parse(text, (unit) => expect(unit.diagnostics()).toHaveLength(60), { errors: true });
  });

  it("goes on after a missing include", () => {
    parse(
      '#include "missing.hpp"\nMissing a;',
      (unit) => {
        expect(unit.diagnostics().map((d) => d.message)).toEqual([
          "'missing.hpp' file not found",
          "unknown type name 'Missing'",
        ]);
        expect(unit.includedFile(find(unit, "inclusion directive"))).toBeNull();
      },
      { errors: true },
    );
  });
});
