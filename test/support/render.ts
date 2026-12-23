/** All API pages of a model as HTML, made by the components without building a site. */
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import ApiIndex from "../../src/astro/components/ApiIndex.astro";
import ApiPage from "../../src/astro/components/ApiPage.astro";
import References from "../../src/astro/components/References.astro";
import { createSite } from "../../src/astro/site.ts";
import type { Ending } from "../../src/astro/urls.ts";
import { REFERENCES } from "../../src/core/build/files.ts";
import type { Model } from "../../src/core/model.ts";

/** Stands for the layout: a title and a link in the menu. */
const frame = (title: string, content: string) =>
  `<!doctype html><html><head><title>${title}</title></head><body><nav><a href="/api/">Overview</a></nav><main><h1 id="_top">${title}</h1>${content}</main></body></html>`;

/** By path in the output folder. */
export async function renderAll(model: Model, base = "/", ending: Ending = "/"): Promise<Map<string, string>> {
  const container = await AstroContainer.create();
  const site = createSite({ model, base, route: "/api", ending });
  const file = (path: string) => `api${path && `/${path}`}${ending === ".html" ? ".html" : "/index.html"}`;
  const result = new Map([[file(""), frame("API reference", await container.renderToString(ApiIndex, { props: { site } }))]]);
  for (const page of Object.values(model.pages)) {
    result.set(file(page.path), frame(page.title.replaceAll("<", "&lt;"), await container.renderToString(ApiPage, { props: { site, page } })));
  }
  if (model.references) result.set(file(REFERENCES), frame("References", await container.renderToString(References, { props: { site } })));
  return result;
}
