/// <reference types="astro/client" />

// `tsc` can't read components. `astro check` can, and checks their real properties.
declare module "*.astro" {
  import type { AstroComponentFactory } from "astro/runtime/server/index.js";
  const component: AstroComponentFactory;
  export default component;
}

declare module "virtual:varde/theme";

/* eslint-disable @typescript-eslint/consistent-type-imports -- an import statement can't have a relative path in here */
declare module "virtual:varde/config" {
  export const route: string;
  export const base: string;
  export const ending: import("./urls.ts").Ending;
  export const macros: Record<string, string>;
  export const namespaces: string[];
  export const guides: import("./guides/backlinks.ts").GuideSettings | null;
}

declare module "virtual:varde/layout" {
  const component: (props: import("./layout.ts").LayoutProps) => unknown;
  export default component;
}
