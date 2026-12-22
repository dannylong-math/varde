/// <reference types="astro/client" />

// `tsc` can't read components. `astro check` can, and checks their real properties.
declare module "*.astro" {
  import type { AstroComponentFactory } from "astro/runtime/server/index.js";
  const component: AstroComponentFactory;
  export default component;
}

declare module "virtual:varde/theme";

declare module "virtual:varde/config" {
  import type { Ending } from "./urls.ts";
  export const route: string;
  export const ending: Ending;
  export const macros: Record<string, string>;
}

declare module "virtual:varde/layout" {
  import type { LayoutProps } from "./layout.ts";
  const component: (props: LayoutProps) => unknown;
  export default component;
}
