import { loadModel } from "../load/load.ts";
import { loadConfig } from "./config.ts";

/** The whole model as JSON. The same headers, options and Clang always give the same text. */
export async function dump({ cwd, config }: { cwd: string; config: string | undefined }): Promise<string> {
  const { options, root } = await loadConfig(cwd, config);
  return JSON.stringify(loadModel(options, root), null, 2);
}
