import { CompileSettingsError } from "../clang/compile.ts";
import { LibclangError } from "../clang/ffi.ts";
import { ClangSetupError } from "../clang/locate.ts";
import { loadModel } from "../load/load.ts";
import { ConfigError, loadConfig } from "./config.ts";

/** The whole model as JSON. The same headers, options and Clang always give the same text. */
export async function dump({ cwd, config }: { cwd: string; config: string | undefined }): Promise<string> {
  const { options, root } = await loadConfig(cwd, config);
  return JSON.stringify(loadModel(options, root), null, 2);
}

/** What went wrong, for people. Null for a mistake in varde itself, which needs its stack. */
export function explain(error: unknown): string | null {
  if (error instanceof ConfigError) return `${error.message}\n${error.fix}`;
  if (error instanceof ClangSetupError || error instanceof CompileSettingsError || error instanceof LibclangError) {
    return `${error.message}\nRun varde doctor to check the setup`;
  }
  return null;
}
