import { defineConfig, devices } from "@playwright/test";
import { MENU_SITE, PORT, SITES } from "./test/demo/sites.js";
import { FUGACITY_SITES } from "./test/fugacity/sites.js";

/**
 * `astro preview` for a site that is built already. When an AI agent runs Astro, it puts servers in the background,
 * and Playwright then thinks that the server has stopped. `--ignore-lock` prevents that.
 */
const preview = (port: number, config = "", env: Record<string, string> = {}, base = "/", root = "playground") => ({
  command: `node node_modules/astro/bin/astro.mjs preview --root ${root} ${config} --port ${port} --ignore-lock`,
  url: `http://localhost:${port}${base}`,
  env,
  reuseExistingServer: false,
});

/** For `bun run test:faults`, which builds only some of the sites: their names, as in `demo-article`. Default: all. */
const only = process.env["VARDE_TEST_SITES"]?.split(",");
const isUsed = (name: string): boolean => !only || only.includes(name);

// Tests the built playground, demo site and documentation of Fugacity. `bun run test:browser` builds them first.
export default defineConfig({
  testDir: "test/browser",
  testMatch: "*.browser.ts",
  fullyParallel: true,
  forbidOnly: Boolean(process.env["CI"]),
  reporter: process.env["CI"] ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: devices["Desktop Chrome"] }],
  webServer: [
    ...(isUsed("playground") ? [preview(PORT)] : []),
    ...SITES.filter(({ preset }) => isUsed(`demo-${preset}`)).map(({ preset, base, port: demo }) =>
      preview(demo, "--config demo.config.mjs", { VARDE_DEMO_PRESET: preset, VARDE_DEMO_BASE: base }, base),
    ),
    ...FUGACITY_SITES.filter(({ name }) => isUsed(`fugacity-${name}`)).map(({ name, base, port: fugacity }) => preview(fugacity, "", { VARDE_SITE: name }, base, "test/fugacity")),
    ...(isUsed("menu") ? [MENU_SITE.port, MENU_SITE.routerPort].map((port, at) => preview(port, "", { VARDE_MENU_SITE: at === 0 ? "plain" : "router" }, MENU_SITE.base, "test/menu")) : []),
  ],
});
