/**
 * The only module that calls libclang.
 *
 * A wrong call here crashes Node instead of throwing, so:
 * - Everything goes through `TranslationUnit`, which refuses to work once its memory is released.
 * - `Libclang.parse` releases it when the callback returns. Copy out plain data; never keep a `Cursor` or `Type`.
 * - Strings, tokens and diagnostics are copied into JavaScript and released before a method returns.
 * - Offsets are UTF-8 bytes, as in libclang.
 *
 * Kinds are the names libclang gives them (`FunctionTemplate`, `LValueReference`), because the numbers
 * may change between versions.
 */
import { randomUUID } from "node:crypto";
import koffi from "koffi";

type Pointer = bigint | null;

/** The translation unit that a cursor or type belongs to. libclang crashes when it gets one from another unit. */
const OWNER = Symbol("owner");
/** On a type from `unwrapped`: the type that it was taken out of. */
const WRAPPER = Symbol("wrapper");

/** A place in the syntax tree. Only valid inside the `Libclang.parse` callback that produced it. */
export interface Cursor {
  readonly kind: number;
  readonly xdata: number;
  readonly data: readonly Pointer[];
  readonly [OWNER]?: object;
}

/** A C++ type. Only valid inside the `Libclang.parse` callback that produced it. */
export interface Type {
  readonly kind: number;
  readonly data: readonly Pointer[];
  readonly [OWNER]?: object;
  readonly [WRAPPER]?: Type;
}

export interface Location {
  /** The path as Clang saw it; null for built-in and command-line definitions. */
  file: string | null;
  /** UTF-8 byte offset in the file. */
  offset: number;
}

export interface LineLocation extends Location {
  /** Counted from 1; the column counts bytes. */
  line: number;
  column: number;
}

export interface Extent {
  start: Location;
  /** Just after the last character. */
  end: Location;
}

export interface ByteRange {
  file: string;
  start: number;
  end: number;
}

/**
 * What a location inside a macro expansion means: where the macro is used (`expansion`), or the same except
 * that macro arguments count as themselves (`file`). libclang also has "spelling" locations, but LLVM 18 and 22
 * disagree about those.
 */
export type LocationMode = "expansion" | "file";

export interface ClangToken {
  kind: "punctuation" | "keyword" | "identifier" | "literal" | "comment";
  text: string;
  /** UTF-8 byte offsets in the file. */
  start: number;
  end: number;
  /** The syntax-tree node that the token belongs to; only when asked for. */
  cursor: Cursor | null;
}

export interface Diagnostic {
  severity: "ignored" | "note" | "warning" | "error" | "fatal";
  message: string;
  location: LineLocation;
  /** The flag that controls it, such as `-Wunused`; empty for errors. */
  option: string;
  notes: Diagnostic[];
}

export interface ParseRequest {
  /** Path of the main file. It need not exist when `unsaved` has its text. */
  file: string;
  /** Compiler arguments, without the program name and the file. */
  args: readonly string[];
  /** Text to use instead of what is on disk, by path. */
  unsaved?: Readonly<Record<string, string>>;
  /** Record macros and inclusions. Needed for macro cursors and skipped ranges. Default true. */
  preprocessing?: boolean;
  /**
   * Leave out function bodies, which is faster. Default false, because functions with a body then no longer
   * count as definitions.
   */
  skipFunctionBodies?: boolean;
}

export class LibclangError extends Error {
  override name = "LibclangError";
}

// ------------------------------------------------------------------ C types

const CXString = koffi.struct({ data: "const void *", flags: "unsigned int" });
const CXCursor = koffi.struct({ kind: "int", xdata: "int", data: koffi.array("const void *", 3) });
const CXType = koffi.struct({ kind: "int", data: koffi.array("void *", 2) });
const CXToken = koffi.struct({ int_data: koffi.array("unsigned int", 4), ptr_data: "void *" });
const TOKEN_SIZE = koffi.sizeof(CXToken);
const CXSourceLocation = koffi.struct({ ptr_data: koffi.array("const void *", 2), int_data: "unsigned int" });
interface RawLocation {
  int_data: number;
}
/** Positions from here on are of what macros have produced. */
const IN_MACRO = 2 ** 31;
const CXSourceRange = koffi.struct({
  ptr_data: koffi.array("const void *", 2),
  begin_int_data: "unsigned int",
  end_int_data: "unsigned int",
});
const CXSourceRangeList = koffi.struct({ count: "unsigned int", ranges: "void *" });
const CXUnsavedFile = koffi.struct({ Filename: "str", Contents: "str", Length: "unsigned long" });
// koffi 3.5.1 gives an unnamed prototype the same name as the struct before it, and then confuses pointers to
// the two. Names are global to the process, and this module can be loaded twice, so the name must be unique.
const CXCursorVisitor = koffi.pointer(
  koffi.proto(`CXCursorVisitor_${randomUUID()}`, "int", [CXCursor, CXCursor, "void *"]),
);

/**
 * Where Clang writes a file, an offset, a line and a column. A big library asks for hundreds of thousands of locations, and memory that
 * koffi would allocate and convert for each takes several times as long as the question.
 */
const answer = { file: new BigUint64Array(1), line: new Uint32Array(1), column: new Uint32Array(1), offset: new Uint32Array(1) };

// Declared `unknown` because koffi doesn't export the type, which `tsc` would have to name in `ffi.d.ts`.
const outPointer: unknown = koffi.out(koffi.pointer("void *"));
const outUnsigned: unknown = koffi.out(koffi.pointer("unsigned int"));

type CType = Parameters<typeof koffi.sizeof>[0];

/** C signatures, checked against `clang-c/Index.h` of LLVM 18 and 22. */
const FUNCTIONS = {
  clang_getClangVersion: [CXString, []],
  clang_getCString: ["str", [CXString]],
  clang_disposeString: ["void", [CXString]],
  clang_toggleCrashRecovery: ["void", ["unsigned int"]],

  clang_createIndex: ["void *", ["int", "int"]],
  clang_disposeIndex: ["void", ["void *"]],
  clang_parseTranslationUnit2: [
    "int",
    ["void *", "str", "str *", "int", koffi.pointer(CXUnsavedFile), "unsigned int", "unsigned int", outPointer],
  ],
  clang_disposeTranslationUnit: ["void", ["void *"]],

  clang_getDiagnosticSetFromTU: ["void *", ["void *"]],
  clang_getNumDiagnosticsInSet: ["unsigned int", ["void *"]],
  clang_getDiagnosticInSet: ["void *", ["void *", "unsigned int"]],
  clang_getChildDiagnostics: ["void *", ["void *"]],
  clang_disposeDiagnosticSet: ["void", ["void *"]],
  clang_disposeDiagnostic: ["void", ["void *"]],
  clang_getDiagnosticSeverity: ["int", ["void *"]],
  clang_getDiagnosticSpelling: [CXString, ["void *"]],
  clang_getDiagnosticLocation: [CXSourceLocation, ["void *"]],
  clang_getDiagnosticOption: [CXString, ["void *", "void *"]],

  clang_getFile: ["void *", ["void *", "str"]],
  clang_getFileName: [CXString, ["void *"]],
  clang_getLocationForOffset: [CXSourceLocation, ["void *", "void *", "unsigned int"]],
  clang_equalLocations: ["unsigned int", [CXSourceLocation, CXSourceLocation]],
  clang_getRange: [CXSourceRange, [CXSourceLocation, CXSourceLocation]],
  clang_getRangeStart: [CXSourceLocation, [CXSourceRange]],
  clang_getRangeEnd: [CXSourceLocation, [CXSourceRange]],
  // The last four are where to write the file, line, column and offset. Null for what isn't needed.
  clang_getExpansionLocation: ["void", [CXSourceLocation, "void *", "void *", "void *", "void *"]],
  clang_getFileLocation: ["void", [CXSourceLocation, "void *", "void *", "void *", "void *"]],
  clang_Location_isInSystemHeader: ["int", [CXSourceLocation]],
  clang_getAllSkippedRanges: ["void *", ["void *"]],
  clang_disposeSourceRangeList: ["void", ["void *"]],

  clang_tokenize: ["void", ["void *", CXSourceRange, outPointer, outUnsigned]],
  clang_annotateTokens: ["void", ["void *", "void *", "unsigned int", "void *"]],
  clang_disposeTokens: ["void", ["void *", "void *", "unsigned int"]],
  clang_getTokenKind: ["int", [CXToken]],
  clang_getTokenSpelling: [CXString, ["void *", CXToken]],
  clang_getTokenExtent: [CXSourceRange, ["void *", CXToken]],

  clang_getTranslationUnitCursor: [CXCursor, ["void *"]],
  clang_visitChildren: ["unsigned int", [CXCursor, CXCursorVisitor, "void *"]],
  clang_equalCursors: ["unsigned int", [CXCursor, CXCursor]],
  clang_getCursorKindSpelling: [CXString, ["int"]],
  clang_isReference: ["unsigned int", ["int"]],
  clang_isExpression: ["unsigned int", ["int"]],
  clang_isAttribute: ["unsigned int", ["int"]],
  clang_getCursorSpelling: [CXString, [CXCursor]],
  clang_getCursorDisplayName: [CXString, [CXCursor]],
  clang_getCursorUSR: [CXString, [CXCursor]],
  clang_getCursorLocation: [CXSourceLocation, [CXCursor]],
  clang_getCursorExtent: [CXSourceRange, [CXCursor]],
  clang_Cursor_getSpellingNameRange: [CXSourceRange, [CXCursor, "unsigned int", "unsigned int"]],
  clang_getCursorSemanticParent: [CXCursor, [CXCursor]],
  clang_getCursorLexicalParent: [CXCursor, [CXCursor]],
  clang_getCursorReferenced: [CXCursor, [CXCursor]],
  clang_getCursorDefinition: [CXCursor, [CXCursor]],
  clang_getCanonicalCursor: [CXCursor, [CXCursor]],
  clang_getSpecializedCursorTemplate: [CXCursor, [CXCursor]],
  clang_getTemplateCursorKind: ["int", [CXCursor]],
  clang_getNumOverloadedDecls: ["unsigned int", [CXCursor]],
  clang_getOverloadedDecl: [CXCursor, [CXCursor, "unsigned int"]],
  clang_Cursor_getNumArguments: ["int", [CXCursor]],
  clang_Cursor_getArgument: [CXCursor, [CXCursor, "unsigned int"]],
  clang_getIncludedFile: ["void *", [CXCursor]],
  clang_getEnumConstantDeclValue: ["int64_t", [CXCursor]],
  clang_getEnumConstantDeclUnsignedValue: ["uint64_t", [CXCursor]],
  clang_getCXXAccessSpecifier: ["int", [CXCursor]],
  clang_Cursor_getStorageClass: ["int", [CXCursor]],
  clang_getCursorExceptionSpecificationType: ["int", [CXCursor]],

  clang_isCursorDefinition: ["unsigned int", [CXCursor]],
  clang_isVirtualBase: ["unsigned int", [CXCursor]],
  clang_Cursor_isAnonymous: ["unsigned int", [CXCursor]],
  clang_Cursor_isAnonymousRecordDecl: ["unsigned int", [CXCursor]],
  clang_Cursor_isInlineNamespace: ["unsigned int", [CXCursor]],
  clang_Cursor_isFunctionInlined: ["unsigned int", [CXCursor]],
  clang_Cursor_isVariadic: ["unsigned int", [CXCursor]],
  clang_Cursor_isBitField: ["unsigned int", [CXCursor]],
  clang_Cursor_isMacroFunctionLike: ["unsigned int", [CXCursor]],
  clang_Cursor_isMacroBuiltin: ["unsigned int", [CXCursor]],
  clang_EnumDecl_isScoped: ["unsigned int", [CXCursor]],
  clang_CXXField_isMutable: ["unsigned int", [CXCursor]],
  clang_CXXRecord_isAbstract: ["unsigned int", [CXCursor]],
  clang_CXXMethod_isConst: ["unsigned int", [CXCursor]],
  clang_CXXMethod_isStatic: ["unsigned int", [CXCursor]],
  clang_CXXMethod_isVirtual: ["unsigned int", [CXCursor]],
  clang_CXXMethod_isPureVirtual: ["unsigned int", [CXCursor]],
  clang_CXXMethod_isDefaulted: ["unsigned int", [CXCursor]],
  clang_CXXMethod_isDeleted: ["unsigned int", [CXCursor]],
  clang_CXXMethod_isExplicit: ["unsigned int", [CXCursor]],

  clang_getCursorType: [CXType, [CXCursor]],
  clang_getCursorResultType: [CXType, [CXCursor]],
  clang_getTypedefDeclUnderlyingType: [CXType, [CXCursor]],
  clang_getEnumDeclIntegerType: [CXType, [CXCursor]],
  clang_getTypeSpelling: [CXString, [CXType]],
  clang_getTypeKindSpelling: [CXString, ["int"]],
  clang_getTypeDeclaration: [CXCursor, [CXType]],
  clang_getCanonicalType: [CXType, [CXType]],
  clang_getPointeeType: [CXType, [CXType]],
  clang_getElementType: [CXType, [CXType]],
  clang_getResultType: [CXType, [CXType]],
  clang_Type_getNamedType: [CXType, [CXType]],
  clang_getNumArgTypes: ["int", [CXType]],
  clang_getArgType: [CXType, [CXType, "unsigned int"]],
  clang_Type_getNumTemplateArguments: ["int", [CXType]],
  clang_Type_getTemplateArgumentAsType: [CXType, [CXType, "unsigned int"]],
  clang_Type_getCXXRefQualifier: ["int", [CXType]],
  clang_isConstQualifiedType: ["unsigned int", [CXType]],
} satisfies Record<string, [unknown, unknown[]]>;

type Api = Record<keyof typeof FUNCTIONS, (...args: unknown[]) => unknown>;

/** Yes-or-no questions for `TranslationUnit.is`. A question that doesn't fit the cursor's kind gives false. */
const PREDICATES = {
  definition: "clang_isCursorDefinition",
  virtualBase: "clang_isVirtualBase",
  /** Unnamed namespace, class, union or enum. */
  anonymous: "clang_Cursor_isAnonymous",
  /** Unnamed class or union whose members belong to the enclosing class. */
  anonymousRecord: "clang_Cursor_isAnonymousRecordDecl",
  inlineNamespace: "clang_Cursor_isInlineNamespace",
  /** Includes functions that are implicitly inline. */
  inline: "clang_Cursor_isFunctionInlined",
  variadic: "clang_Cursor_isVariadic",
  bitField: "clang_Cursor_isBitField",
  functionLikeMacro: "clang_Cursor_isMacroFunctionLike",
  builtinMacro: "clang_Cursor_isMacroBuiltin",
  scopedEnum: "clang_EnumDecl_isScoped",
  mutable: "clang_CXXField_isMutable",
  abstract: "clang_CXXRecord_isAbstract",
  const: "clang_CXXMethod_isConst",
  static: "clang_CXXMethod_isStatic",
  virtual: "clang_CXXMethod_isVirtual",
  pureVirtual: "clang_CXXMethod_isPureVirtual",
  defaulted: "clang_CXXMethod_isDefaulted",
  deleted: "clang_CXXMethod_isDeleted",
  explicit: "clang_CXXMethod_isExplicit",
} as const satisfies Record<string, keyof Api>;

export type Predicate = keyof typeof PREDICATES;

// Positions are the values of the C enums. They are part of libclang's stable interface.
const PARSE_ERRORS = [
  "no translation unit",
  "general failure",
  "Clang crashed",
  "invalid call",
  // libclang calls this an "AST read error", but what causes it here is an argument that Clang refuses.
  "Clang does not accept these arguments",
];
const SEVERITIES = ["ignored", "note", "warning", "error", "fatal"] as const;
const TOKEN_KINDS = ["punctuation", "keyword", "identifier", "literal", "comment"] as const;
const ACCESS = [null, "public", "protected", "private"] as const;
const STORAGE = [null, null, "extern", "static", null, null, null, "register"] as const;
const REF_QUALIFIERS = [null, "&", "&&"] as const;
const EXCEPTION_SPECS = [
  "none", "throw()", "throw(...)", "ms-any", "noexcept", "noexcept(...)",
  "unevaluated", "uninstantiated", "unparsed", "nothrow",
] as const;
export type ExceptionSpec = (typeof EXCEPTION_SPECS)[number];

const PREPROCESSING_RECORD = 0x01;
const SKIP_FUNCTION_BODIES = 0x40;
/** Go on after a fatal error, such as a missing include, so that all problems are reported together. */
const KEEP_GOING = 0x200;

/**
 * Kinds of unsigned integer types. `wchar_t` is missing: whether it is signed depends on the processor, and
 * libclang does not tell.
 */
const UNSIGNED_KINDS = new Set(["Bool", "Char_U", "UChar", "Char8", "Char16", "Char32", "UShort", "UInt", "ULong", "ULongLong"]);

const VISIT_CONTINUE = 1;

/** The kinds from `CXCursor_FirstInvalid` to `CXCursor_LastInvalid`, which mean "nothing"; a null cursor has the first. */
const isInvalid = (kind: number): boolean => kind >= 70 && kind <= 73;

const LOCATION_FUNCTIONS = {
  expansion: "clang_getExpansionLocation",
  file: "clang_getFileLocation",
} as const satisfies Record<LocationMode, keyof Api>;

// ------------------------------------------------------------------ library

const loaded = new Map<string, Libclang>();

/** Loads libclang from an exact path. Loading the same path again returns the same object. */
export function loadLibclang(path: string): Libclang {
  let lib = loaded.get(path);
  if (!lib) {
    lib = new Libclang(path);
    loaded.set(path, lib);
  }
  return lib;
}

export class Libclang {
  /** The full text, such as `Ubuntu clang version 22.1.2 (2ubuntu1)`. */
  readonly version: string;
  readonly major: number;
  readonly path: string;
  readonly #api: Api;
  /**
   * One visitor, registered once. koffi frees a callback passed directly only when the outermost native call
   * returns, so visits nested inside a visit fail after 64 of them.
   */
  readonly #visitor: bigint;
  #children: Cursor[] = [];

  /** Use `loadLibclang`. */
  constructor(path: string) {
    this.path = path;
    try {
      const library = koffi.load(path);
      this.#api = Object.fromEntries(
        Object.entries(FUNCTIONS).map(([name, [result, args]]) => [name, library.func(name, result as CType, args as CType[])]),
      ) as unknown as Api;
    } catch (error) {
      throw new LibclangError(`Cannot load libclang from ${path}: ${(error as Error).message}`, { cause: error });
    }
    this.#visitor = koffi.register((cursor: Cursor) => {
      this.#children.push(cursor);
      return VISIT_CONTINUE;
    }, CXCursorVisitor);
    this.version = this.#string(this.#api.clang_getClangVersion());
    this.major = Number(/version (\d+)/.exec(this.version)?.[1]);
  }

  /**
   * Parses one file and hands the result to `use`. All of Clang's memory is released when `use` returns, so
   * it must return plain data. Errors in the C++ don't throw; look at `unit.diagnostics()`.
   */
  parse<T>(request: ParseRequest, use: (unit: TranslationUnit) => T): T {
    const api = this.#api;
    const unsaved = Object.entries(request.unsaved ?? {}).map(([Filename, Contents]) => ({
      Filename,
      Contents,
      Length: Buffer.byteLength(Contents),
    }));
    // Clang gives up after 20 errors otherwise. This comes first, so that the caller's arguments win.
    const args = ["-ferror-limit=0", ...request.args];
    const options =
      KEEP_GOING |
      ((request.preprocessing ?? true) ? PREPROCESSING_RECORD : 0) |
      ((request.skipFunctionBodies ?? false) ? SKIP_FUNCTION_BODIES : 0);

    const index = api.clang_createIndex(0, 0);
    const out: [Pointer] = [null];
    let code: number;
    // Clang's crash recovery turns a crash while parsing into an error code. It does that with signal
    // handlers, which would otherwise stay installed and get in the way of Node's own.
    api.clang_toggleCrashRecovery(1);
    try {
      code = api.clang_parseTranslationUnit2(
        index, request.file, args, args.length, unsaved, unsaved.length, options, out,
      ) as number;
    } finally {
      api.clang_toggleCrashRecovery(0);
    }
    if (code !== 0 || out[0] === null) {
      api.clang_disposeIndex(index);
      throw new LibclangError(`Cannot parse ${request.file}: ${PARSE_ERRORS[code]}: ${request.args.join(" ")}`);
    }

    const handle = { pointer: out[0] as Pointer };
    try {
      return use(new TranslationUnit(api, handle, request.unsaved ?? {}, (value) => this.#string(value), (cursor) => this.#visit(cursor)));
    } finally {
      api.clang_disposeTranslationUnit(handle.pointer);
      handle.pointer = null;
      api.clang_disposeIndex(index);
    }
  }

  #string(value: unknown): string {
    // Null is possible in C, but not from the functions used here: they give an empty string for "nothing".
    const text = this.#api.clang_getCString(value) as string;
    this.#api.clang_disposeString(value);
    return text;
  }

  #visit(cursor: Cursor): Cursor[] {
    const children: Cursor[] = [];
    this.#children = children;
    this.#api.clang_visitChildren(cursor, this.#visitor, null);
    return children;
  }
}

// ------------------------------------------------------------------ translation unit

/** A parsed file with everything it includes. Methods return null where C++ has no answer. */
export class TranslationUnit {
  readonly #library: Api;
  readonly #handle: { readonly pointer: Pointer };
  readonly #unsaved: Readonly<Record<string, string>>;
  readonly #string: (value: unknown) => string;
  readonly #visit: (cursor: Cursor) => Cursor[];
  readonly #fileNames = new Map<Pointer, string>();
  readonly #texts = new Map<Pointer, Buffer | null>();
  /** See `#at`. */
  readonly #starts = new Map<Pointer, number>();
  #isCounted: boolean | undefined;
  readonly #cursorKinds = new Map<number, string>();
  readonly #typeKinds = new Map<number, string>();

  /** Use `Libclang.parse`. */
  constructor(
    api: Api,
    handle: { readonly pointer: Pointer },
    unsaved: Readonly<Record<string, string>>,
    string: (value: unknown) => string,
    visit: (cursor: Cursor) => Cursor[],
  ) {
    this.#library = api;
    this.#handle = handle;
    this.#unsaved = unsaved;
    this.#string = string;
    this.#visit = visit;
  }

  /** The library, unless this unit's memory has been released. */
  get #api(): Api {
    this.#requireAlive();
    return this.#library;
  }

  #requireAlive(): void {
    if (this.#handle.pointer === null) throw new LibclangError("This translation unit has already been released");
  }

  // ---------------------------------------------------------------- tree

  /** The cursor for the whole file. */
  root(): Cursor {
    return this.#mark(this.#api.clang_getTranslationUnitCursor(this.#handle.pointer) as Cursor);
  }

  /** Direct children, in source order. */
  children(cursor: Cursor): Cursor[] {
    this.#requireAlive();
    return this.#visit(this.#own(cursor)).map((child) => this.#mark(child));
  }

  kind(cursor: Cursor): string {
    return this.#kindName(this.#cursorKinds, "clang_getCursorKindSpelling", cursor.kind);
  }

  /** Whether it is a reference, expression or attribute, which all belong to the declaration around them. */
  isPart({ kind }: Cursor): boolean {
    const api = this.#api;
    return [api.clang_isReference, api.clang_isExpression, api.clang_isAttribute].some((is) => is(kind) !== 0);
  }

  equal(a: Cursor, b: Cursor): boolean {
    return this.#api.clang_equalCursors(this.#own(a), this.#own(b)) !== 0;
  }

  // ---------------------------------------------------------------- cursors

  spelling(cursor: Cursor): string {
    return this.#string(this.#api.clang_getCursorSpelling(this.#own(cursor)));
  }

  /** The spelling with parameter types or template arguments, such as `f(int)`. */
  displayName(cursor: Cursor): string {
    return this.#string(this.#api.clang_getCursorDisplayName(this.#own(cursor)));
  }

  /** Clang's stable identifier; empty for cursors that aren't declarations. */
  usr(cursor: Cursor): string {
    return this.#string(this.#api.clang_getCursorUSR(this.#own(cursor)));
  }

  is(cursor: Cursor, predicate: Predicate): boolean {
    return this.#api[PREDICATES[predicate]](this.#own(cursor)) !== 0;
  }

  /** The namespace, class or file that it belongs to. */
  semanticParent(cursor: Cursor): Cursor | null {
    return this.#cursor(this.#api.clang_getCursorSemanticParent(this.#own(cursor)));
  }

  /** Where it is written; differs from the semantic parent for friends and out-of-class definitions. */
  lexicalParent(cursor: Cursor): Cursor | null {
    return this.#cursor(this.#api.clang_getCursorLexicalParent(this.#own(cursor)));
  }

  /** What a reference refers to. A declaration refers to itself. */
  referenced(cursor: Cursor): Cursor | null {
    return this.#cursor(this.#api.clang_getCursorReferenced(this.#own(cursor)));
  }

  definition(cursor: Cursor): Cursor | null {
    return this.#cursor(this.#api.clang_getCursorDefinition(this.#own(cursor)));
  }

  /** The same cursor for all redeclarations. */
  canonical(cursor: Cursor): Cursor | null {
    return this.#cursor(this.#api.clang_getCanonicalCursor(this.#own(cursor)));
  }

  /** The template that a specialisation or instantiation comes from. */
  specializedTemplate(cursor: Cursor): Cursor | null {
    return this.#cursor(this.#api.clang_getSpecializedCursorTemplate(this.#own(cursor)));
  }

  /** What a template would be without its header, such as `CXXMethod` or `StructDecl`; null if not a template. */
  templateKind(cursor: Cursor): string | null {
    const kind = this.#api.clang_getTemplateCursorKind(this.#own(cursor)) as number;
    return isInvalid(kind) ? null : this.#kindName(this.#cursorKinds, "clang_getCursorKindSpelling", kind);
  }

  /** The candidates of an `OverloadedDeclRef`. */
  overloads(cursor: Cursor): Cursor[] {
    const count = this.#api.clang_getNumOverloadedDecls(this.#own(cursor)) as number;
    return Array.from({ length: count }, (_, i) =>
      this.#mark(this.#api.clang_getOverloadedDecl(this.#own(cursor), i) as Cursor),
    );
  }

  /** Parameters of a function or method. Empty for function templates: use the `ParmDecl` children there. */
  parameters(cursor: Cursor): Cursor[] {
    const count = this.#api.clang_Cursor_getNumArguments(this.#own(cursor)) as number;
    return Array.from({ length: Math.max(count, 0) }, (_, i) =>
      this.#mark(this.#api.clang_Cursor_getArgument(this.#own(cursor), i) as Cursor),
    );
  }

  access(cursor: Cursor): "public" | "protected" | "private" | null {
    return ACCESS[this.#api.clang_getCXXAccessSpecifier(this.#own(cursor)) as number] ?? null;
  }

  storageClass(cursor: Cursor): "extern" | "static" | "register" | null {
    return STORAGE[this.#api.clang_Cursor_getStorageClass(this.#own(cursor)) as number] ?? null;
  }

  /** Null for cursors that aren't functions. */
  exceptionSpec(cursor: Cursor): ExceptionSpec | null {
    return EXCEPTION_SPECS[this.#api.clang_getCursorExceptionSpecificationType(this.#own(cursor)) as number] ?? null;
  }

  enumValue(cursor: Cursor): bigint {
    const parent = this.semanticParent(cursor);
    const type = parent && this.enumIntegerType(parent);
    const unsigned = type !== null && UNSIGNED_KINDS.has(this.typeKind(this.canonicalType(type)));
    const name = unsigned ? "clang_getEnumConstantDeclUnsignedValue" : "clang_getEnumConstantDeclValue";
    return BigInt(this.#api[name](this.#own(cursor)) as number | bigint);
  }

  /** The path that an `InclusionDirective` leads to; null when it was not found. */
  includedFile(cursor: Cursor): string | null {
    return this.#fileName(this.#api.clang_getIncludedFile(this.#own(cursor)) as Pointer);
  }

  // ---------------------------------------------------------------- types

  type(cursor: Cursor): Type | null {
    return this.#type(this.#api.clang_getCursorType(this.#own(cursor)));
  }

  /** Return type of a function cursor. */
  resultType(cursor: Cursor): Type | null {
    return this.#type(this.#api.clang_getCursorResultType(this.#own(cursor)));
  }

  /** What a `typedef` or alias stands for. */
  aliasedType(cursor: Cursor): Type | null {
    return this.#type(this.#api.clang_getTypedefDeclUnderlyingType(this.#own(cursor)));
  }

  enumIntegerType(cursor: Cursor): Type | null {
    return this.#type(this.#api.clang_getEnumDeclIntegerType(this.#own(cursor)));
  }

  typeKind(type: Type): string {
    return this.#kindName(this.#typeKinds, "clang_getTypeKindSpelling", type.kind);
  }

  typeSpelling(type: Type): string {
    return this.#string(this.#api.clang_getTypeSpelling(this.#own(type[WRAPPER] ?? type)));
  }

  typeDeclaration(type: Type): Cursor | null {
    return this.#cursor(this.#api.clang_getTypeDeclaration(this.#own(type)));
  }

  /** Without aliases. */
  canonicalType(type: Type): Type {
    return this.#mark(this.#api.clang_getCanonicalType(this.#own(type[WRAPPER] ?? type)) as Type);
  }

  /** What a pointer or reference points to. */
  pointee(type: Type): Type | null {
    return this.#type(this.#api.clang_getPointeeType(this.#own(type)));
  }

  elementType(type: Type): Type | null {
    return this.#type(this.#api.clang_getElementType(this.#own(type)));
  }

  /**
   * Older versions wrap a type that is written as `n::A` or `struct A` in one of kind `Elaborated`; LLVM 22 does
   * not. This removes the wrapper, so that all methods give the same for all versions.
   */
  unwrapped(type: Type): Type {
    const inner = this.#type(this.#api.clang_Type_getNamedType(this.#own(type)));
    // The wrapper holds the `const`, so questions about that still go to the wrapper.
    return inner ? Object.assign(inner, { [WRAPPER]: type }) : type;
  }

  functionResult(type: Type): Type | null {
    return this.#type(this.#api.clang_getResultType(this.#own(type)));
  }

  functionArguments(type: Type): Type[] {
    const count = this.#api.clang_getNumArgTypes(this.#own(type)) as number;
    return Array.from({ length: Math.max(count, 0) }, (_, i) =>
      this.#mark(this.#api.clang_getArgType(this.#own(type), i) as Type),
    );
  }

  /** An entry is null when the argument is a value or a template instead of a type. */
  templateArguments(type: Type): (Type | null)[] {
    const count = this.#api.clang_Type_getNumTemplateArguments(this.#own(type)) as number;
    return Array.from({ length: Math.max(count, 0) }, (_, i) =>
      this.#type(this.#api.clang_Type_getTemplateArgumentAsType(this.#own(type), i)),
    );
  }

  isConst(type: Type): boolean {
    return this.#api.clang_isConstQualifiedType(this.#own(type[WRAPPER] ?? type)) !== 0;
  }

  /** The `&` or `&&` after a method's parameters, from the method's type. */
  refQualifier(type: Type): "&" | "&&" | null {
    return REF_QUALIFIERS[this.#api.clang_Type_getCXXRefQualifier(this.#own(type)) as number] ?? null;
  }

  // ---------------------------------------------------------------- locations

  location(cursor: Cursor, mode: LocationMode = "file"): Location {
    return this.#location(this.#api.clang_getCursorLocation(this.#own(cursor)), mode);
  }

  /** Attributes, and for some kinds the template header, can lie outside it. */
  extent(cursor: Cursor, mode: LocationMode = "file"): Extent {
    return this.#extent(this.#api.clang_getCursorExtent(this.#own(cursor)), mode);
  }

  /** The first piece of the name. */
  nameExtent(cursor: Cursor, mode: LocationMode = "file"): Extent {
    return this.#extent(this.#api.clang_Cursor_getSpellingNameRange(this.#own(cursor), 0, 0), mode);
  }

  isInSystemHeader(cursor: Cursor): boolean {
    return this.#api.clang_Location_isInSystemHeader(this.#api.clang_getCursorLocation(this.#own(cursor))) !== 0;
  }

  /** Parts that `#if` left out where a file was included first, by file. Needs `preprocessing`. */
  skippedRanges(): Map<string, ByteRange[]> {
    const list = this.#api.clang_getAllSkippedRanges(this.#handle.pointer) as Pointer;
    try {
      const { count, ranges } = koffi.decode(list, CXSourceRangeList) as { count: number; ranges: Pointer };
      const all = count === 0 ? [] : (koffi.decode(ranges, CXSourceRange, count) as unknown[]);
      const byFile = new Map<string, ByteRange[]>();
      for (const range of all) {
        const { start, end } = this.#extent(range, "expansion");
        // A file that is included again is listed again, usually as skipped by its own include guard.
        const isFirst = (file: string): boolean => this.#api.clang_equalLocations(this.#at(this.#file(file), start.offset), this.#api.clang_getRangeStart(range)) !== 0;
        if (start.file === null || !isFirst(start.file)) continue;
        const known = byFile.get(start.file);
        const one = { file: start.file, start: start.offset, end: end.offset };
        if (known) known.push(one);
        else byFile.set(start.file, [one]);
      }
      return byFile;
    } finally {
      this.#api.clang_disposeSourceRangeList(list);
    }
  }

  // ---------------------------------------------------------------- tokens

  /**
   * The tokens in a stretch of a file, comments included. With `annotate`, each has its cursor, from which
   * `referenced` gives the symbol that it names.
   */
  tokens(range: ByteRange, options: { annotate?: boolean } = {}): ClangToken[] {
    const file = this.#file(range.file);
    return this.#tokenize(file, this.#api.clang_getRange(this.#at(file, range.start), this.#at(file, range.end)), range.end, options);
  }

  /** The tokens of what a cursor stands for. None if it is in no file. */
  tokensOf(cursor: Cursor): ClangToken[] {
    const { end } = this.extent(cursor);
    return end.file === null ? [] : this.#tokenize(this.#file(end.file), this.#api.clang_getCursorExtent(this.#own(cursor)), end.offset, {});
  }

  #tokenize(file: Pointer, range: unknown, last: number, options: { annotate?: boolean }): ClangToken[] {
    const api = this.#api;
    const unit = this.#handle.pointer;
    const outTokens: [Pointer] = [null];
    const outCount: [number] = [0];
    api.clang_tokenize(unit, range, outTokens, outCount);
    const [pointer] = outTokens;
    const [count] = outCount;
    if (count === 0) return [];
    try {
      const cursors = options.annotate ? this.#annotate(pointer, count) : null;
      const contents = this.#contents(file);
      const layout = contents && this.#tokenLayout(pointer, count, contents);
      const tokens = layout ? [] : (koffi.decode(pointer, CXToken, count) as unknown[]);
      const list: ClangToken[] = [];
      for (let i = 0; i < count; i++) {
        const token = layout?.(i) ?? this.#askToken(tokens[i] ?? this.#tokenAt(pointer, i));
        // Clang includes the token that begins exactly at the end.
        if (token.start < last) list.push({ ...token, cursor: cursors ? (cursors[i] as Cursor) : null });
      }
      return list;
    } finally {
      api.clang_disposeTokens(unit, pointer, count);
    }
  }

  #tokenAt(tokens: Pointer, i: number): unknown {
    return koffi.decode(tokens, i * TOKEN_SIZE, CXToken);
  }

  /** What libclang's functions say about a token. */
  #askToken(token: unknown): Omit<ClangToken, "cursor"> {
    const api = this.#api;
    const unit = this.#handle.pointer;
    const { start, end } = this.#extent(api.clang_getTokenExtent(unit, token), "file");
    return {
      kind: TOKEN_KINDS[api.clang_getTokenKind(token) as number] as ClangToken["kind"],
      text: this.#string(api.clang_getTokenSpelling(unit, token)),
      start: start.offset,
      end: end.offset,
    };
  }

  /**
   * Reads tokens from Clang's memory. Asking for each takes six calls, which for a library with millions of tokens is
   * longer than parsing it. Clang does not document the layout, although it has been the same since 2010: kind, position
   * and length. So this compares some tokens with the answers of the functions, and gives null if any differs.
   *
   * The function that it gives returns null for a token that has to be asked for, because a line break is inside it.
   */
  #tokenLayout(pointer: Pointer, count: number, contents: Buffer): ((i: number) => Omit<ClangToken, "cursor"> | null) | null {
    const data = new Uint32Array(koffi.view(pointer, count * TOKEN_SIZE).slice(0));
    const field = (i: number, at: number): number => data[(i * TOKEN_SIZE) / 4 + at] as number;
    const first = this.#askToken(this.#tokenAt(pointer, 0));
    // Positions count through all files, so all in one file differ from the offset by the same number.
    const base = field(0, 1) - first.start;
    const read = (i: number): Omit<ClangToken, "cursor"> | null => {
      const start = field(i, 1) - base;
      const end = start + field(i, 2);
      const kind = TOKEN_KINDS[field(i, 0)] as ClangToken["kind"];
      const text = contents.toString("utf8", start, end);
      return kind !== "comment" && /[\\?]/.test(text) ? null : { kind, text, start, end };
    };
    const isSame = (i: number): boolean => {
      const [mine, asked] = [read(i), this.#askToken(this.#tokenAt(pointer, i))];
      return mine === null || (mine.kind === asked.kind && mine.text === asked.text && mine.start === asked.start && mine.end === asked.end);
    };
    return [0, 1, 2, count >> 2, count >> 1, count - 2, count - 1].filter((i) => i >= 0 && i < count).every(isSame) ? read : null;
  }

  /** Null for files that the caller did not give, because what is on disk may have changed since Clang read it. */
  #contents(file: Pointer): Buffer | null {
    let text = this.#texts.get(file);
    if (text === undefined) {
      const unsaved = this.#unsaved[this.#fileName(file) as string];
      text = unsaved === undefined ? null : Buffer.from(unsaved);
      this.#texts.set(file, text);
    }
    return text;
  }

  #annotate(tokens: Pointer, count: number): Cursor[] {
    const buffer = koffi.alloc(CXCursor, count) as unknown;
    try {
      this.#api.clang_annotateTokens(this.#handle.pointer, tokens, count, buffer);
      return (koffi.decode(buffer, CXCursor, count) as Cursor[]).map((cursor) => this.#mark(cursor));
    } finally {
      koffi.free(buffer);
    }
  }

  // ---------------------------------------------------------------- diagnostics

  diagnostics(): Diagnostic[] {
    const set = this.#api.clang_getDiagnosticSetFromTU(this.#handle.pointer);
    try {
      return this.#diagnostics(set);
    } finally {
      this.#api.clang_disposeDiagnosticSet(set);
    }
  }

  #diagnostics(set: unknown): Diagnostic[] {
    const api = this.#api;
    return Array.from({ length: api.clang_getNumDiagnosticsInSet(set) as number }, (_, i) => {
      const diagnostic = api.clang_getDiagnosticInSet(set, i);
      try {
        return {
          severity: SEVERITIES[api.clang_getDiagnosticSeverity(diagnostic) as number] as Diagnostic["severity"],
          message: this.#string(api.clang_getDiagnosticSpelling(diagnostic)),
          location: this.#lineLocation(api.clang_getDiagnosticLocation(diagnostic)),
          option: this.#string(api.clang_getDiagnosticOption(diagnostic, null)),
          // This set belongs to the diagnostic; it must not be released separately.
          notes: this.#diagnostics(api.clang_getChildDiagnostics(diagnostic)),
        };
      } finally {
        api.clang_disposeDiagnostic(diagnostic);
      }
    });
  }

  // ---------------------------------------------------------------- helpers

  /** Marks a new cursor or type as belonging to this unit. koffi ignores the extra property. */
  #mark<T extends Cursor | Type>(value: T): T {
    return Object.assign(value, { [OWNER]: this.#handle });
  }

  /** Lets a cursor or type through only if it belongs to this unit. */
  #own<T extends Cursor | Type>(value: T): T {
    if (value[OWNER] !== this.#handle) throw new LibclangError("This cursor or type belongs to another translation unit");
    return value;
  }

  #kindName(cache: Map<number, string>, name: keyof Api, kind: number): string {
    let text = cache.get(kind);
    if (text === undefined) {
      text = this.#string(this.#api[name](kind));
      cache.set(kind, text);
    }
    return text;
  }

  #cursor(value: unknown): Cursor | null {
    const cursor = value as Cursor;
    return isInvalid(cursor.kind) ? null : this.#mark(cursor);
  }

  #type(value: unknown): Type | null {
    const type = value as Type;
    return type.kind === 0 ? null : this.#mark(type);
  }

  #file(path: string): Pointer {
    const file = this.#api.clang_getFile(this.#handle.pointer, path) as Pointer;
    if (file === null) throw new LibclangError(`${path} is not part of this translation unit`);
    return file;
  }

  #fileName(file: Pointer): string | null {
    if (file === null) return null;
    let name = this.#fileNames.get(file);
    if (name === undefined) {
      name = this.#string(this.#api.clang_getFileName(file));
      this.#fileNames.set(file, name);
    }
    return name;
  }

  #location(location: unknown, mode: LocationMode): Location {
    this.#api[LOCATION_FUNCTIONS[mode]](location, answer.file, null, null, answer.offset);
    const file = answer.file[0] || null;
    const offset = answer.offset[0] as number;
    const position = (location as RawLocation).int_data;
    if (file !== null && position < IN_MACRO) {
      const start = position - offset;
      if (!((this.#starts.get(file) ?? IN_MACRO) <= start)) this.#starts.set(file, start);
    }
    return { file: this.#fileName(file), offset };
  }

  /**
   * A place in a file, where it was included first. For each question, libclang's own function looks through everything
   * that Clang has read. But positions count through all files, so the start of a file follows from any place in it
   * that was seen before. Clang does not document that, so the first result is compared with that function.
   */
  #at(file: Pointer, offset: number): RawLocation {
    const ask = (): RawLocation => this.#api.clang_getLocationForOffset(this.#handle.pointer, file, offset) as RawLocation;
    const start = this.#starts.get(file);
    if (start === undefined || this.#isCounted === false) return ask();
    this.#sample ??= ask();
    const place = { ...this.#sample, int_data: start + offset };
    this.#isCounted ??= place.int_data === this.#sample.int_data;
    return this.#isCounted ? place : this.#sample;
  }
  #sample: RawLocation | undefined;

  #lineLocation(location: unknown): LineLocation {
    this.#api.clang_getFileLocation(location, null, answer.line, answer.column, null);
    return { ...this.#location(location, "file"), line: answer.line[0] as number, column: answer.column[0] as number };
  }

  #extent(range: unknown, mode: LocationMode): Extent {
    return {
      start: this.#location(this.#api.clang_getRangeStart(range), mode),
      end: this.#location(this.#api.clang_getRangeEnd(range), mode),
    };
  }
}
