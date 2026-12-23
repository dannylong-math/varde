import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseOptions } from "../core/options.ts";
import type { ResolvedOptions } from "../core/options.ts";

export const CONFIG_FILE = "varde.config.mjs";

export interface LoadedConfig {
  path: string;
  /** The folder that relative paths in the options start from. */
  root: string;
  options: ResolvedOptions;
}

/** A config file that is missing, does not run, or has mistakes in it. */
export class ConfigError extends Error {
  override name = "ConfigError";
  readonly fix: string;

  constructor(message: string, fix: string) {
    super(message);
    this.fix = fix;
  }
}

/** Loads and checks the config file. `file` is relative to `cwd`. */
export async function loadConfig(cwd: string, file = CONFIG_FILE): Promise<LoadedConfig> {
  const path = resolve(cwd, file);
  if (!existsSync(path)) {
    throw new ConfigError(
      `${path} does not exist`,
      `Run this in the folder with ${CONFIG_FILE}, use --config <file>, or create it with:\n` +
        '  import { defineConfig } from "varde";\n' +
        '  export default defineConfig({ headers: ["../include/**/*.hpp"], namespaces: ["my_library"] });',
    );
  }
  let module: { default?: unknown };
  try {
    // eslint-disable-next-line varde/boundaries -- the user's own file
    module = (await import(pathToFileURL(path).href)) as { default?: unknown };
  } catch (error) {
    throw new ConfigError(`${path} does not run: ${String(error)}`, "Correct the error in the file");
  }
  if (module.default === undefined) {
    throw new ConfigError(`${path} has no default export`, "Write `export default defineConfig({ ... })`");
  }
  try {
    return { path, root: dirname(path), options: parseOptions(module.default) };
  } catch (error) {
    throw new ConfigError(`${path}: ${(error as Error).message}`, "Correct the options listed above");
  }
}
