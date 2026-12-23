/** `varde doctor`: checks everything that the tool needs, and says how to fix what is wrong. */
import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { compileArguments, DEFAULT_STD, findFiles } from "../clang/compile.ts";
import { ClangSetupError, LIBCLANG_VARIABLE, openClang } from "../clang/locate.ts";
import type { Clang } from "../clang/locate.ts";
import { readProgram } from "../clang/read.ts";
import { LibclangError } from "../clang/ffi.ts";
import type { Diagnostic } from "../clang/ffi.ts";
import { buildModel } from "../core/build/build.ts";
import type { ResolvedOptions } from "../core/options.ts";
import { loadConfig } from "./config.ts";
import type { ConfigError, LoadedConfig } from "./config.ts";
import { checkNode } from "./node-version.ts";
import type { Check } from "./node-version.ts";

const SOURCES: Record<Clang["source"], string> = {
  option: "from the `libclang` option",
  environment: `from ${LIBCLANG_VARIABLE}`,
  search: "the newest one installed",
};

export interface DoctorOptions {
  cwd: string;
  config?: string | undefined;
  env?: Readonly<Record<string, string | undefined>>;
  nodeVersion?: string;
}

export async function doctor(options: DoctorOptions): Promise<Check[]> {
  const { cwd, env = process.env, nodeVersion = process.versions.node } = options;
  const checks: Check[] = [checkNode(nodeVersion)];

  let config: LoadedConfig | null = null;
  let configCheck: Check;
  try {
    config = await loadConfig(cwd, options.config);
    configCheck = { name: "Config", status: "ok", detail: config.path };
  } catch (error) {
    const { message, fix } = error as ConfigError;
    configCheck = { name: "Config", status: "failed", detail: message, fix };
  }

  // A mistake in the config must not hide whether Clang works, so that is checked in any case.
  const { clang, checks: clangChecks } = checkClang(config, env);
  checks.push(...clangChecks, configCheck);

  if (config && clang) checks.push(...checkSettings(config, clang));
  else checks.push({ name: "Compile settings", status: "skipped", detail: "needs a working config and libclang" });
  return checks;
}

function checkClang(
  config: LoadedConfig | null,
  env: Readonly<Record<string, string | undefined>>,
): { clang: Clang | null; checks: Check[] } {
  const libclang = config?.options.libclang;
  try {
    const clang = openClang({ libclang: libclang && resolve((config).root, libclang), env });
    const { path, version } = clang.library;
    return {
      clang,
      checks: [
        { name: "libclang", status: "ok", detail: `${path} (${version}), ${SOURCES[clang.source]}` },
        { name: "Clang's headers", status: "ok", detail: clang.resourceDir },
      ],
    };
  } catch (error) {
    if (!(error instanceof ClangSetupError)) throw error;
    const failed = { status: "failed", detail: error.message, fix: error.fix } as const;
    return {
      clang: null,
      checks:
        error.part === "library"
          ? [
              { name: "libclang", ...failed },
              { name: "Clang's headers", status: "skipped", detail: "needs libclang" },
            ]
          : [
              { name: "libclang", status: "ok", detail: "found and loaded" },
              { name: "Clang's headers", ...failed },
            ],
    };
  }
}

function checkSettings({ options, root }: LoadedConfig, clang: Clang): Check[] {
  let args: string[];
  try {
    args = compileArguments(options.compile, root, clang.resourceDir);
  } catch (error) {
    return [
      {
        name: "Compile settings",
        status: "failed",
        detail: (error as Error).message,
        fix: "Correct `compile.compileCommands`; CMake writes the file with -DCMAKE_EXPORT_COMPILE_COMMANDS=ON",
      },
    ];
  }

  const missing = options.compile.includes.map((path) => resolve(root, path)).filter((path) => !isFolder(path));
  if (missing.length > 0) {
    return [
      {
        name: "Compile settings",
        status: "failed",
        detail: `These include folders do not exist: ${missing.join(", ")}`,
        fix: "Correct `compile.includes`; paths are relative to the config file",
      },
    ];
  }

  // `<vector>` needs both the C++ standard library and Clang's own headers.
  let problem: Diagnostic | undefined;
  try {
    [problem] = errorsIn(clang, args, root, "#include <vector>\nstd::vector<int> varde_doctor;\n");
  } catch (error) {
    if (!(error instanceof LibclangError)) throw error;
    return [{ name: "Compile settings", status: "failed", detail: error.message, fix: "Correct `compile`" }];
  }
  if (problem) {
    return [
      {
        name: "Compile settings",
        status: "failed",
        detail: `Clang cannot compile a file that includes <vector>: ${describe(problem)}`,
        fix: problem.message.includes("file not found")
          ? "Install a C++ standard library: sudo apt install g++ (on macOS: xcode-select --install)"
          : "Correct `compile`",
      },
    ];
  }
  const standard = args.find((arg) => arg.startsWith("-std=")) ?? `-std=${DEFAULT_STD}`;
  return [{ name: "Compile settings", status: "ok", detail: standard }, ...checkHeaders(options, root, clang)];
}

function checkHeaders(options: ResolvedOptions, root: string, clang: Clang): Check[] {
  for (const [option, patterns] of [["headers", options.headers], ["docs", options.docs]] as const) {
    const useless = patterns.filter((pattern) => findFiles([pattern], root).length === 0);
    if (useless.length > 0) {
      return [
        {
          name: "Headers",
          status: "failed",
          detail: `No files match ${useless.join(", ")}`,
          fix: `Correct \`${option}\`; patterns are relative to ${root}`,
        },
      ];
    }
  }

  const headers = findFiles(options.headers, root, options.exclude);
  const program = readProgram(options, root, clang);
  const errors = program.diagnostics.filter(({ severity }) => severity !== "warning");
  const [first] = errors;
  if (!first) {
    const wrong = buildModel(program, options).problems.filter(({ file, rule }) => file === null && rule === "unresolved-link");
    return [
      { name: "Headers", status: "ok", detail: `${headers.length} read without errors` },
      ...wrong.map(({ message, suggestion }): Check => ({ name: "Options", status: "failed", detail: message, fix: suggestion as string })),
      ...(wrong.length === 0 ? [{ name: "Options", status: "ok", detail: `there is something to document in ${options.namespaces.join(", ")}` } as const] : []),
    ];
  }
  const lost = /^'(.*)' file not found/.exec(first.message)?.[1];
  return [
    {
      name: "Headers",
      status: "failed",
      detail: `Clang finds ${errors.length} ${errors.length === 1 ? "error" : "errors"}, so types may be wrong. The first: ${describe({ message: first.message, location: first })}`,
      fix: lost
        ? `Add the folder that contains ${lost} to \`compile.includes\``
        : (first.suggestion ?? "Give `compile` the same standard, includes and defines as your compiler, or correct the code"),
    },
  ];
}

function errorsIn(clang: Clang, args: string[], root: string, text: string): Diagnostic[] {
  const file = join(root, "varde-doctor.cpp");
  return clang.library.parse({ file, args, unsaved: { [file]: text } }, (unit) =>
    unit.diagnostics().filter(({ severity }) => severity === "error" || severity === "fatal"),
  );
}

function describe({ message, location: { file, line } }: { message: string; location: { file: string | null; line: number } }): string {
  return file ? `${file}:${line}: ${message}` : message;
}

function isFolder(path: string): boolean {
  return existsSync(path) && statSync(path).isDirectory();
}

