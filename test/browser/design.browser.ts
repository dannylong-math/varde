import { AxeBuilder } from "@axe-core/playwright";
import { expect, test as base } from "@playwright/test";
import type { Page } from "@playwright/test";
import { outline } from "../../src/astro/outline.ts";
import { resolveTheme } from "../../src/core/theme.ts";
import { SITES } from "../demo/sites.js";
import { demoModel, REVIEW_PAGES } from "../model/index.ts";
import { boxes, gapRule, names, overlaps, sideways } from "./checks.ts";

const SIZES = {
  phone: { width: 390, height: 844 },
  laptop: { width: 1366, height: 900 },
  wide: { width: 1920, height: 1080 },
};
const MODES = ["light", "dark"] as const;
type Site = (typeof SITES)[number];

const [article] = SITES;
const address = ({ port, base }: Site, path: string) => `http://localhost:${port}${base.replace(/\/$/, "")}${path}`;
const PRESSURE = "/api/fugacity/pressure/";
const PENG_ROBINSON = "/api/fugacity/PengRobinson/";

/** Fails when the page has errors, or asks for something that is missing or on another server. */
const test = base.extend<{ faults: string[] }>({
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
      page.on("requestfailed", (request) => faults.push(`Failed: ${request.url()}`));
      page.on("request", (request) => {
        if (!/^(http:\/\/localhost:|data:|blob:)/.test(request.url())) faults.push(`Another server: ${request.url()}`);
      });
      await use(faults);
      expect(faults).toEqual([]);
    },
    { auto: true },
  ],
});

async function open(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
}

function pageAt(path: string) {
  const entry = demoModel.pages[path];
  if (!entry) throw new Error(`No page ${path}`);
  return entry;
}

/** The names of the boxes on a page, in order, from the model. */
function titles(path: string): string[] {
  return outline(demoModel, pageAt(path)).flatMap(({ sections }) => sections.map(({ title }) => title));
}

for (const site of SITES) {
  for (const [size, viewport] of Object.entries(SIZES)) {
    for (const mode of MODES) {
      test.describe(`${site.preset}, ${size}, ${mode}`, () => {
        test.use({ viewport, colorScheme: mode });

        for (const path of REVIEW_PAGES) {
          test(path, async ({ page }) => {
            await open(page, address(site, `/api/${path}/`));
            for (const summary of await page.locator(".varde-collapsed > summary").all()) await summary.click();
            await page.evaluate(() => scrollTo(0, 0));

            expect(await boxes(page, titles(path))).toEqual([]);
            expect(await overlaps(page)).toEqual([]);
            expect(await sideways(page)).toEqual([]);
            if (titles(path).length > 1) {
              expect(await gapRule(page)).toEqual([]);
              expect(await names(page, { contents: true })).toEqual([]);
            }
          });
        }

        test("accessibility", async ({ page }) => {
          for (const path of REVIEW_PAGES) {
            await open(page, address(site, `/api/${path}/`));
            for (const summary of await page.locator(".varde-collapsed > summary").all()) await summary.click();
            // The label of Starlight's own search button leaves out "Ctrl K". That is not ours to change.
            const { violations } = await new AxeBuilder({ page }).exclude("site-search > button").analyze();
            const found = violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target, failureSummary }) => [target, failureSummary]) }));
            expect(found, path).toEqual([]);
          }
        });
      });
    }
  }

  test(`${site.preset}: loads its own fonts and colours, also on hand-written pages`, async ({ page }) => {
    const theme = resolveTheme({ preset: site.preset, colors: { light: {}, dark: {} }, fonts: {} });
    const rgb = (hex: string) => `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(", ")})`;
    for (const path of [PRESSURE, "/dev/guide/", "/"]) {
      await open(page, address(site, path));
      const found = await page.evaluate(() => ({
        background: getComputedStyle(document.body).backgroundColor,
        text: getComputedStyle(document.querySelector(".sl-markdown-content p") ?? document.body).fontFamily,
        code: getComputedStyle(document.querySelector("main code") ?? document.body).fontFamily,
        heading: getComputedStyle(document.querySelector("h1") ?? document.body).fontFamily,
        nav: getComputedStyle(document.querySelector("nav.sidebar a") ?? document.body).fontFamily,
        loaded: [...document.fonts].filter(({ status }) => status === "loaded").map(({ family }) => family.replaceAll('"', "")),
      }));
      expect(found.background, path).toBe(rgb(theme.light.background));
      for (const [place, font] of [["text", "prose"], ["code", "code"], ["heading", "headings"], ["nav", "interface"]] as const) {
        expect(found[place], `${path} ${place}`).toMatch(new RegExp(`^"${theme.fonts[font]}`));
        expect(found.loaded.some((family) => family.startsWith(theme.fonts[font])), `${path} ${font}`).toBe(true);
      }
    }
  });

  test(`${site.preset}: every link and anchor inside the site exists`, async ({ request }) => {
    const pages = new Map<string, string>();
    const read = async (url: string) => {
      const known = pages.get(url);
      if (known !== undefined) return known;
      const response = await request.get(url);
      const html = response.ok() ? await response.text() : "";
      pages.set(url, html);
      return html;
    };
    const missing: string[] = [];
    let checked = 0;
    for (const { path } of Object.values(demoModel.pages)) {
      const start = address(site, `/api/${path}/`);
      for (const [, href = ""] of (await read(start)).matchAll(/<a\s[^>]*?href="([^"]*)"/g)) {
        const url = new URL(href, start);
        if (url.origin !== new URL(start).origin) continue;
        checked++;
        const anchor = decodeURIComponent(url.hash.slice(1));
        url.hash = "";
        const html = await read(url.href);
        if (html === "" || (anchor !== "" && !html.includes(`id="${anchor}"`))) missing.push(`${path}: ${href}`);
      }
    }
    expect(missing).toEqual([]);
    expect(checked).toBeGreaterThan(200);
  });
}

test.describe("the checks notice when a rule is broken", () => {
  const all = async (page: Page) => ({
    boxes: await boxes(page, titles("fugacity/pressure")),
    overlaps: await overlaps(page),
    gaps: await gapRule(page),
    sideways: await sideways(page),
    names: await names(page, { contents: false }),
  });
  const faults: [name: string, check: keyof Awaited<ReturnType<typeof all>>, css: string][] = [
    ["no border", "boxes", ".varde-symbol { border: 0 }"],
    ["no border on one side", "boxes", ".varde-symbol { border-inline-start: 0 }"],
    ["a border that can't be seen", "boxes", ".varde-symbol { border-color: var(--varde-color-background) }"],
    ["no header bar", "boxes", ".varde-symbol__bar { background: var(--varde-color-background) }"],
    ["text that sticks out", "overlaps", ".varde-table { margin-inline-start: -4rem }"],
    ["sections that overlap", "overlaps", ".varde-symbol + .varde-symbol { margin-block-start: -3rem }"],
    ["a header bar over the signature", "overlaps", ".varde-symbol::before { display: none }"],
    ["functions close together", "gaps", ".varde-symbol { margin-block-start: 2rem !important }"],
    ["much room inside", "gaps", ".varde-overload > .varde-table { margin-block-start: 4rem }"],
    ["much room at the bottom", "gaps", ".varde-symbol__body { padding-block-end: 4rem }"],
    ["a name that scrolls away", "names", ".varde-symbol__bar { position: static }"],
    ["a name behind Starlight's header", "names", ":root { --varde-sticky-top: 0px !important }"],
    ["a page that is too wide", "sideways", ".varde-signature { width: 200vw }"],
  ];
  for (const [name, check, css] of faults) {
    test(name, async ({ page }) => {
      await page.setViewportSize(SIZES.laptop);
      await open(page, address(article, PRESSURE));
      expect((await all(page))[check]).toEqual([]);
      await page.evaluate(() => scrollTo(0, 0));
      await page.addStyleTag({ content: css });
      expect((await all(page))[check]).not.toEqual([]);
    });
  }

  test("a contents list that marks nothing", async ({ page }) => {
    await page.route("**/*.js", (route) => route.fulfill({ body: "", contentType: "text/javascript" }));
    await page.setViewportSize(SIZES.laptop);
    await open(page, address(article, PRESSURE));
    expect(await names(page, { contents: true })).toContainEqual(expect.stringContaining("does not mark calc_pressure_dT"));
  });
});

test("the signatures in the browser are those of the model", async ({ page }) => {
  for (const path of REVIEW_PAGES) {
    await open(page, address(article, `/api/${path}/`));
    const shown = await page.locator(".varde-signature").evaluateAll((list) => list.map((element) => element.textContent));
    const entry = pageAt(path);
    const ids = outline(demoModel, entry).flatMap(({ sections }) => sections.flatMap(({ symbols }) => symbols));
    for (const id of [entry.symbol, ...ids].filter((id) => id !== null)) {
      expect(shown, id).toContain(demoModel.symbols[id]?.signature.map(({ text }) => text).join(""));
    }
  }
});

test("a link to a function goes to its start, also from further down in the same function", async ({ page }) => {
  await page.setViewportSize(SIZES.laptop);
  await open(page, address(article, PRESSURE));
  const contents = page.locator("starlight-toc");
  for (const name of ["calc_pressure_dc", "calc_pressure", "calc_pressure_dT"]) {
    const section = page.locator(`section[aria-labelledby="${name}"]`);
    await section.evaluate((element: HTMLElement) => scrollTo(0, element.getBoundingClientRect().bottom + scrollY - 300));
    await contents.getByRole("link", { name, exact: true }).click();
    await expect.poll(async () => (await section.boundingBox())?.y).toBeGreaterThan(64);
    expect((await section.boundingBox())?.y).toBeLessThan(110);
    await expect(contents.locator('a[aria-current="true"]')).toHaveText(name);
    await page.evaluate(() => history.replaceState(null, "", location.pathname));
  }
});

test("a link to a private member opens the part that it is in", async ({ page }) => {
  await open(page, `${address(article, PENG_ROBINSON)}#to_pure`);
  await expect(page.locator('section[aria-labelledby="to_pure"]')).toBeInViewport();
});

test("the switch for light and dark changes the API pages too", async ({ page }) => {
  await page.setViewportSize(SIZES.laptop);
  await open(page, address(article, PRESSURE));
  const color = () => page.locator(".varde-symbol__bar").first().evaluate((bar) => getComputedStyle(bar).backgroundColor);
  const light = await color();
  await page.getByLabel("Select theme").first().selectOption("dark");
  expect(await color()).not.toBe(light);
  await page.reload();
  expect(await color()).not.toBe(light);
});

test.describe("without Starlight", () => {
  for (const mode of MODES) {
    test(`the pages look the same, ${mode}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: mode });
      for (const path of REVIEW_PAGES) {
        await open(page, address(article, `/dev/plain/${path}/`));
        expect(await boxes(page, titles(path))).toEqual([]);
        expect(await overlaps(page)).toEqual([]);
        expect(await sideways(page)).toEqual([]);
        const { violations } = await new AxeBuilder({ page }).analyze();
        expect(violations.map(({ id, nodes }) => [id, nodes.map(({ target }) => target)]), path).toEqual([]);
      }
      await open(page, address(article, "/dev/plain/fugacity/pressure/"));
      expect(await gapRule(page)).toEqual([]);
      expect(await names(page, { contents: false })).toEqual([]);
      const theme = resolveTheme({ preset: "article", colors: { light: {}, dark: {} }, fonts: {} });
      const text = await page.locator(".varde").evaluate((element) => getComputedStyle(element).getPropertyValue("--varde-color-text"));
      expect(text).toBe(theme[mode].text);
    });
  }
});

test.describe("with the keyboard", () => {
  /** The focused element in a section, and whether it can be seen. */
  const focused = (page: Page) =>
    page.evaluate(() => {
      const element = document.activeElement as HTMLElement;
      const box = element.getBoundingClientRect();
      const { outlineStyle, outlineWidth } = getComputedStyle(element);
      const hit = document.elementFromPoint(box.left + 2, box.top + Math.min(box.height / 2, 8));
      return {
        text: element.textContent.trim().slice(0, 40),
        isInText: Boolean(element.closest(".varde")),
        hasOutline: outlineStyle !== "none" && parseFloat(outlineWidth) >= 2,
        isSeen: Boolean(hit && (element.contains(hit) || hit.contains(element)) && !hit.closest(".varde-symbol__bar")),
      };
    });

  for (const key of ["Tab", "Shift+Tab"]) {
    test(`${key} goes through all links, and each can be seen`, async ({ page }) => {
      await page.setViewportSize(SIZES.laptop);
      await open(page, address(article, PRESSURE));
      const links = page.locator(".varde a, .varde [tabindex]");
      const count = await links.count();
      const texts = (await links.allTextContents()).map((text) => text.trim().slice(0, 40));
      if (key === "Tab") await page.locator(".varde").evaluate((element) => { element.tabIndex = -1; element.focus(); });
      else await page.locator("footer a").first().focus();
      const seen: string[] = [];
      for (let index = 0; index < count; index++) {
        await page.keyboard.press(key);
        const state = await focused(page);
        expect(state, `${key} number ${index + 1}`).toMatchObject({ isInText: true, hasOutline: true, isSeen: true });
        seen.push(state.text);
      }
      expect(key === "Tab" ? seen : seen.reverse()).toEqual(texts);
    });
  }

  test("formulas that are too wide can be scrolled, and others are not in the way", async ({ page }) => {
    await page.setViewportSize(SIZES.phone);
    await open(page, address(article, PENG_ROBINSON));
    const wide = page.locator(".varde-equation[tabindex]").first();
    await expect(wide).toHaveAttribute("aria-label", "Equation, scrolls sideways");
    await expect(wide).toHaveAttribute("data-more", "");
    await wide.focus();
    await page.keyboard.press("End");
    for (let press = 0; press < 30; press++) await page.keyboard.press("ArrowRight");
    await expect(wide).not.toHaveAttribute("data-more");
    await page.setViewportSize({ width: 3000, height: 900 });
    await expect(page.locator(".varde-equation:not([tabindex])").first()).toBeVisible();
  });

  test("private members can be opened", async ({ page }) => {
    await open(page, address(article, PENG_ROBINSON));
    const section = page.locator('section[aria-labelledby="to_pure"]');
    await expect(section).toBeHidden();
    await page.locator(".varde-collapsed > summary").focus();
    await page.keyboard.press("Enter");
    await expect(section).toBeVisible();
  });
});
