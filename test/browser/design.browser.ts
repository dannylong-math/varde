import { AxeBuilder } from "@axe-core/playwright";
import { expect, test as base } from "@playwright/test";
import type { Page } from "@playwright/test";
import { outline, subjectsOf } from "../../src/astro/outline.ts";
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
const EVERYTHING = "/api/specimen/everything/";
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
    ["a high bar that covers the text", "names", ".varde-symbol__bar { min-height: 8rem; inset-block-start: var(--varde-sticky-top) }"],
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
    const ids = outline(demoModel, entry).flatMap(({ sections }) => sections.flatMap((section) => subjectsOf(demoModel, section).map(({ id }) => id)));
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

for (const [size, viewport] of Object.entries(SIZES)) {
  test(`a link to an overload or a member shows its first line, ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    for (const place of [`${PRESSURE}#calc_pressure-02be`, `${EVERYTHING}#Status-failed`, `/dev/plain/fugacity/pressure/#calc_pressure-02be`]) {
      await open(page, address(article, place));
      const target = page.locator(`[id="${place.split("#")[1] ?? ""}"]`);
      await expect(target).toBeInViewport();
      const { top, bar } = await target.evaluate((element) => ({
        top: element.getBoundingClientRect().top,
        bar: element.closest(".varde-symbol")?.querySelector(".varde-symbol__bar")?.getBoundingClientRect().bottom ?? Infinity,
      }));
      expect(top, place).toBeGreaterThanOrEqual(bar);
    }
  });
}

test("a badly written address does no harm", async ({ page }) => {
  await open(page, `${address(article, PRESSURE)}#100%`);
  await expect(page.locator(".varde-symbol").first()).toBeVisible();
});

test("a long title breaks between words", async ({ page }) => {
  await page.setViewportSize(SIZES.phone);
  for (const path of [EVERYTHING, "/dev/plain/specimen/everything/"]) {
    await open(page, address(article, path));
    const lines = await page.locator("h1").evaluate((title) => {
      const found = new Map<number, string>();
      const walker = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (let at = 0; at < (node.textContent?.length ?? 0); at++) {
          const range = document.createRange();
          range.setStart(node, at);
          range.setEnd(node, at + 1);
          const top = Math.round(range.getBoundingClientRect().top);
          found.set(top, (found.get(top) ?? "") + range.toString());
        }
      }
      return [...found.values()].map((line) => line.trim()).filter(Boolean);
    });
    expect(lines.join("")).toBe(pageAt("specimen/everything").title);
    expect(lines.length).toBeGreaterThan(2);
    for (const line of lines) expect(line).toMatch(/^([A-Z]|specimen)[^]*([a-z]|::)$/);
    expect(lines[0]).toBe("specimen::");
  }
});

test.describe("tables on a phone", () => {
  test.use({ viewport: SIZES.phone });

  test("a table in a description keeps its columns", async ({ page }) => {
    await open(page, address(article, EVERYTHING));
    const rows = await page.locator(".varde-members .varde-text-table tr").evaluateAll((list) =>
      list.map((row) => [...row.children].map((cell) => ({ x: Math.round(cell.getBoundingClientRect().left), y: Math.round(cell.getBoundingClientRect().top) }))));
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row.map(({ x }) => x)).toEqual(rows[0]?.map(({ x }) => x));
      expect(new Set(row.map(({ y }) => y)).size).toBe(1);
    }
  });

  test("the columns have names for screen readers, and everyone sees what the rows are", async ({ page }) => {
    await open(page, address(article, EVERYTHING));
    const table = page.getByRole("table").filter({ hasText: "OtherModel" }).last();
    await expect(table.getByRole("columnheader")).toHaveText(["Template parameter", "Description", "Unit", "Parameter", "Description", "Unit"]);
    for (const name of ["Template parameter", "Parameter"]) {
      const box = await table.getByRole("columnheader", { name, exact: true }).boundingBox();
      expect(box?.height).toBeGreaterThan(12);
    }
  });
});

test("the reading width is that of the theme", async ({ page }) => {
  await page.setViewportSize(SIZES.wide);
  await open(page, address(article, PRESSURE));
  const width = () => page.locator(".varde").evaluate((element) => element.getBoundingClientRect().width);
  expect(await width()).toBe(46 * 16);
  await page.addStyleTag({ content: ":root { --varde-width: 40rem }" });
  expect(await width()).toBe(40 * 16);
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
        await page.setViewportSize(SIZES.phone);
        await open(page, address(article, `/dev/plain/${path}/`));
        expect(await sideways(page), `${path} on a phone`).toEqual([]);
        await page.setViewportSize(SIZES.laptop);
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

  test("examples are a stop only when there is something to scroll, and then only one", async ({ page }) => {
    await page.setViewportSize(SIZES.wide);
    await open(page, address(article, PENG_ROBINSON));
    const stops = page.locator(".varde-code[tabindex], .varde-code [tabindex]");
    await expect(stops).toHaveCount(0);
    await page.setViewportSize(SIZES.phone);
    await expect(stops).toHaveCount(1);
  });

  test("a font that arrives late counts too", async ({ page }) => {
    await page.setViewportSize(SIZES.wide);
    await open(page, address(article, PENG_ROBINSON));
    const box = page.locator(".varde-code");
    // Wider text in a box of the same size, which is what a new font does.
    await box.evaluate((element) => { (element.querySelector("pre") as HTMLElement).style.letterSpacing = "1em"; });
    await page.waitForTimeout(100);
    await expect(box).not.toHaveAttribute("tabindex");
    await page.evaluate(() => document.fonts.dispatchEvent(new Event("loadingdone")));
    await expect(box).toHaveAttribute("tabindex", "0");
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
