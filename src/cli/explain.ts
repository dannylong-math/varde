import { CompileSettingsError } from "../clang/compile.ts";
import { LibclangError } from "../clang/ffi.ts";
import { ClangSetupError } from "../clang/locate.ts";
import { ConfigError } from "./config.ts";

/** What went wrong, for people. Null for a mistake in varde itself, which needs its stack. */
export function explain(error: unknown): string | null {
  if (error instanceof ConfigError) return `${error.message}\n${error.fix}`;
  if (error instanceof ClangSetupError || error instanceof CompileSettingsError || error instanceof LibclangError) {
    return `${error.message}\nRun varde doctor to check the setup`;
  }
  return null;
}
