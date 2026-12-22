/** The process that `reader.ts` starts. */
import { CompileSettingsError } from "../clang/compile.ts";
import { LibclangError } from "../clang/ffi.ts";
import { ClangSetupError } from "../clang/locate.ts";
import { readProject } from "./loader.ts";
import type { Answer, Request } from "./reader.ts";

process.on("message", ({ options, root }: Request) => {
  let answer: Answer;
  try {
    const { loaded, inputs } = readProject(options, root);
    answer = { json: JSON.stringify(loaded), inputs };
  } catch (error) {
    const isExplained = [ClangSetupError, CompileSettingsError, LibclangError].some((kind) => error instanceof kind);
    // The rest are mistakes in varde.
    answer = { error: error instanceof Error ? ((isExplained ? null : error.stack) ?? error.message) : String(error) };
  }
  process.send?.(answer);
});
// Ctrl+C in a terminal is meant for the server, which then ends.
process.on("SIGINT", () => {});
process.on("disconnect", () => process.exit());
