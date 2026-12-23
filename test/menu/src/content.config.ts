import { docsLoader } from "@astrojs/starlight/loaders";
import { docsSchema } from "@astrojs/starlight/schema";
import { defineCollection } from "astro:content";
import { cppLoader } from "varde/loader";

export const collections = {
  docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
  // The pages of the C++ headers. The name has to be `cpp`.
  cpp: defineCollection({ loader: cppLoader() }),
};
