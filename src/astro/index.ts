import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";
import { parseOptions } from "../core/options.ts";
import type { VardeOptions } from "../core/options.ts";

/**
 * The Astro integration, without Starlight. For now it only checks the options, so that mistakes show up at
 * startup; the API pages come with checkpoint 3.
 */
export function varde(input: VardeOptions): AstroIntegration {
  const options = parseOptions(input);
  return {
    name: "varde",
    hooks: {
      "astro:config:setup": ({ config, logger }) => {
        logger.debug(`Reading ${options.headers.join(", ")} from ${fileURLToPath(config.root)}`);
      },
    },
  };
}
