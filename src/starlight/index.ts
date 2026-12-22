import type { StarlightPlugin } from "@astrojs/starlight/types";
import { varde } from "../astro/index.ts";
import type { VardeOptions } from "../core/options.ts";

/** The Starlight plugin: adds the `varde` integration to the site. */
export function cppDocs(options: VardeOptions): StarlightPlugin {
  // Outside the hook, so that mistakes in the options are reported even before Starlight starts.
  const integration = varde(options);
  return {
    name: "varde",
    hooks: {
      "config:setup": ({ addIntegration }) => {
        addIntegration(integration);
      },
    },
  };
}
