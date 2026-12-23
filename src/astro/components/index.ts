/** The components, for use in `.astro` files. Node can't load this module; Astro can. */
export { headings } from "../outline.ts";
export type { Heading } from "../outline.ts";
export { createSite } from "../site.ts";
export type { Site, SiteOptions } from "../site.ts";
export { default as ApiIndex } from "./ApiIndex.astro";
export { default as ApiPage } from "./ApiPage.astro";
export { default as Blocks } from "./Blocks.astro";
export { default as Code } from "./Code.astro";
export { default as Documentation } from "./Documentation.astro";
export { default as Inlines } from "./Inlines.astro";
export { default as Name } from "./Name.astro";
export { default as MemberTable } from "./MemberTable.astro";
export { default as ReferenceTable } from "./ReferenceTable.astro";
export { default as Signature } from "./Signature.astro";
export { default as SymbolList } from "./SymbolList.astro";
export { default as SymbolSection } from "./SymbolSection.astro";
export { default as Tokens } from "./Tokens.astro";
export { default as Unit } from "./Unit.astro";
