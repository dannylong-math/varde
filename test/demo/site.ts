import { createSite } from "varde/components";
import { demoModel } from "../model/index.ts";

const COMMIT = "5d25e4d";

export const site = createSite({
  model: demoModel,
  base: import.meta.env.BASE_URL,
  route: "/api",
  sourceUrl: ({ file, line }) => `https://github.com/dannylong-math/fugacity/blob/${COMMIT}/${file}#L${line}`,
});

export const paths = Object.values(demoModel.pages).map((page) => ({ params: { path: page.path }, props: { page } }));
