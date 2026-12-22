/** The model that the tests of the components and the demo pages show. */
import type { Model } from "../../src/core/model.ts";
import { model } from "./build.ts";
import * as fugacity from "./fugacity.ts";
import * as specimen from "./specimen.ts";

export const demoModel: Model = model(
  {
    symbols: [...fugacity.symbols, ...specimen.symbols],
    pages: [...fugacity.pages, ...specimen.pages],
    namedSections: [...fugacity.namedSections, ...specimen.namedSections],
  },
  { ...fugacity.anchors, ...specimen.anchors },
);

/** The four pages of the design review. */
export const REVIEW_PAGES = ["fugacity/PengRobinson", "fugacity/EquationOfState", "fugacity/pressure", "specimen/everything"];
