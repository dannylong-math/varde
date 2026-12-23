/** The first of ten ports for the browser tests. Set VARDE_TEST_PORT when something else uses them. */
export const PORT = Number(process.env["VARDE_TEST_PORT"] ?? 4329);

// The demo site is built once with each preset. One of them is in a subfolder, as on GitHub Pages.
export const SITES = /** @type {const} */ ([
  { preset: "article", base: "/", port: PORT + 1 },
  { preset: "neutral", base: "/library/docs", port: PORT + 2 },
  { preset: "slate", base: "/", port: PORT + 3 },
]);
/** The site with a long sidebar: `test/menu`. It is built with and without Astro's router. */
export const MENU_SITE = { base: "/shapes", port: PORT + 8, routerPort: PORT + 9 };
