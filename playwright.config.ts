import { defineConfig, devices } from "@playwright/test";

const port = 4329;

// Tests the built playground. `bun run test:browser` builds it first.
export default defineConfig({
  testDir: "test/browser",
  testMatch: "*.browser.ts",
  forbidOnly: Boolean(process.env["CI"]),
  reporter: process.env["CI"] ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://localhost:${port}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: devices["Desktop Chrome"] }],
  webServer: {
    // When an AI agent runs Astro, it puts servers in the background, and Playwright then thinks that the server
    // has stopped. `--ignore-lock` prevents that.
    command: `node node_modules/astro/bin/astro.mjs preview --root playground --port ${port} --ignore-lock`,
    port,
    reuseExistingServer: false,
  },
});
