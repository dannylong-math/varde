import type { StarlightRouteData } from "@astrojs/starlight/route-data";

declare global {
  namespace App {
    interface Locals {
      starlightRoute: StarlightRouteData;
      /** Title of the page when it is a C++ name. From VardePage.astro for PageTitle.astro. */
      vardeName?: string;
    }
  }
}
