/// <reference types="astro/client" />

// `tsc` can't read components. `astro check` can, and checks their real properties.
declare module "*.astro" {
  import type { AstroComponentFactory } from "astro/runtime/server/index.js";
  const component: AstroComponentFactory;
  export default component;
}

declare module "virtual:varde/theme";
