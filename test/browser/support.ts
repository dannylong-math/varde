/** What all browser tests share. */
import { AxeBuilder } from "@axe-core/playwright";
import { expect, test as base } from "@playwright/test";
import type { Page } from "@playwright/test";

export const SIZES = {
  phone: { width: 390, height: 844 },
  laptop: { width: 1366, height: 900 },
  wide: { width: 1920, height: 1080 },
};
export const MODES = ["light", "dark"] as const;

/** Address of a page on one of the sites that Playwright starts. */
export const address = ({ port, base }: { port: number; base: string }, path: string) => `http://localhost:${port}${base.replace(/\/$/, "")}${path}`;

/** Fails when the page has errors, or asks for something that is missing or on another server. */
export const test = base.extend<{ faults: string[] }>({
  faults: [
    async ({ page }, use) => {
      const faults: string[] = [];
      page.on("console", (message) => {
        if (["error", "warning"].includes(message.type())) faults.push(message.text());
      });
      page.on("pageerror", (error) => faults.push(error.message));
      page.on("response", (response) => {
        if (response.status() >= 400) faults.push(`${response.status()} ${response.url()}`);
      });
      // A click ends what the browser was still fetching in advance, for a link that the mouse passed. That is no mistake.
      page.on("requestfailed", (request) => {
        if (request.failure()?.errorText !== "net::ERR_ABORTED") faults.push(`Failed: ${request.url()}`);
      });
      page.on("request", (request) => {
        if (!/^(http:\/\/localhost:|data:|blob:)/.test(request.url())) faults.push(`Another server: ${request.url()}`);
      });
      await use(faults);
      expect(faults).toEqual([]);
    },
    { auto: true },
  ],
});

export async function open(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
}

export async function accessibility(page: Page) {
  // What Starlight makes is not ours to change: the label of its search button leaves out "Ctrl K", and on a phone, wide
  // tables and code blocks in guides can't be reached with the keyboard or have no name of their own.
  const others = ["site-search > button", ".sl-markdown-content > table", ".sl-markdown-content > .expressive-code"];
  const { violations } = await others.reduce((axe, selector) => axe.exclude(selector), new AxeBuilder({ page })).analyze();
  return violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target, failureSummary }) => [target, failureSummary]) }));
}
