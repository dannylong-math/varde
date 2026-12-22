/** `varde doctor`: checks everything that the tool needs, and says how to fix what is wrong. */
import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { compileArguments, DEFAULT_STD, findFiles } from "../clang/compile.ts";
import { ClangSetupError, LIBCLANG_VARIABLE, openClang } from "../clang/locate.ts";
import type { Clang } from "../clang/locate.ts";
import { LibclangError } from "../clang/ffi.ts";
import type { Diagnostic } from "../clang/ffi.ts";
import type { ResolvedOptions } from "../core/options.ts";
import { loadConfig } from "./config.ts";
import type { ConfigError, LoadedConfig } from "./config.ts";

/** Astro 7.5.3 needs this. */
export const OLDEST_NODE = "22.23.4";

const SOURCES: Record<Clang["source"], string> = {
  option: "from the `libclang` option",
  environment: `from ${LIBCLANG_VARIABLE}`,
  search: "the newest one installed",
};

export interface Check {
  name: string;
  /** `skipped` means that an earlier failure made the check impossible. */
  status: "ok" | "failed" | "skipped";
  detail: string;
  fix?: string;
}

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

/** The report as text, one check per line with details and fixes below it. */
export function formatChecks(checks: readonly Check[]): string {
  const marks = { ok: "✓", failed: "✗", skipped: "-" };
  const indent = (text: string): string => text.replaceAll("\n", "\n    ");
  const lines = checks.flatMap(({ name, status, detail, fix }) => [
    `${marks[status]} ${name}: ${indent(detail)}`,
    ...(fix ? [`    Fix: ${indent(fix)}`] : []),
  ]);
  const failed = checks.filter((check) => check.status === "failed").length;
  lines.push("", failed === 0 ? "Everything works." : `${failed} ${failed === 1 ? "problem" : "problems"} found.`);
  return lines.join("\n");
}

export function checkNode(version: string): Check {
  const [current, oldest] = [version, OLDEST_NODE].map((text) => text.split(".").map(Number)) as [number[], number[]];
  const difference = current.map((part, i) => part - (oldest[i] as number)).find((part) => part !== 0) ?? 0;
  return difference >= 0
    ? {
        name: "Node",
        status: "ok",
        // Bun reports the version of Node that it imitates.
        detail: process.versions.bun ? `${version} (Bun ${process.versions.bun})` : version,
      }
    : {
        name: "Node",
        status: "failed",
        detail: `${version} is too old; ${OLDEST_NODE} or newer is needed`,
        fix: "nvm install 24",
      };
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
  return [{ name: "Compile settings", status: "ok", detail: standard }, ...checkHeaders(options, root, clang, args)];
}

function checkHeaders(options: ResolvedOptions, root: string, clang: Clang, args: string[]): Check[] {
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

  const headers = findFiles(options.headers, root);
  const errors = errorsIn(clang, args, root, headers.map((path) => `#include ${JSON.stringify(path)}\n`).join(""));
  const [first] = errors;
  if (!first) return [{ name: "Headers", status: "ok", detail: `${headers.length} read without errors` }];
  const lost = /^'(.*)' file not found/.exec(first.message)?.[1];
  return [
    {
      name: "Headers",
      status: "failed",
      detail: `Clang finds ${errors.length} ${errors.length === 1 ? "error" : "errors"}, so types may be wrong. The first: ${describe(first)}`,
      fix: lost
        ? `Add the folder that contains ${lost} to \`compile.includes\``
        : "Give `compile` the same standard, includes and defines as your compiler",
    },
  ];
}

function errorsIn(clang: Clang, args: string[], root: string, text: string): Diagnostic[] {
  const file = join(root, "varde-doctor.cpp");
  return clang.library.parse({ file, args, unsaved: { [file]: text } }, (unit) =>
    unit.diagnostics().filter(({ severity }) => severity === "error" || severity === "fatal"),
  );
}

function describe({ message, location: { file, line } }: Diagnostic): string {
  return file ? `${file}:${line}: ${message}` : message;
}

function isFolder(path: string): boolean {
  return existsSync(path) && statSync(path).isDirectory();
}

