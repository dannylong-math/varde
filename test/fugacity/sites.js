/** The first of several ports for the browser tests of Fugacity's site. */
import { PORT } from "../demo/sites.js";

/**
 * Fugacity's site is built with each preset. One of them is in a subfolder, as on GitHub Pages, and one is of headers
 * in which the functions of each property are marked as a family.
 */
export const FUGACITY_SITES = /** @type {const} */ ([
  { name: "article", preset: "article", base: "/", port: PORT + 4, isTagged: false },
  { name: "neutral", preset: "neutral", base: "/fugacity", port: PORT + 5, isTagged: false },
  { name: "slate", preset: "slate", base: "/", port: PORT + 6, isTagged: false },
  { name: "families", preset: "article", base: "/", port: PORT + 7, isTagged: true },
]);
