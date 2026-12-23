// The parts of a page that a reader can close: SPEC.md section 7.5.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { SITES } from "../demo/sites.js";
import { FUGACITY_SITES } from "../fugacity/sites.js";
import { sideways } from "./checks.ts";
import { accessibility, address, MODES, open, SIZES, test } from "./support.ts";

const [demo] = SITES;
const [fugacity] = FUGACITY_SITES;
const CLASS = address(demo, "/api/fugacity/PengRobinson/");
const TOPIC = address(demo, "/api/core/");
const PLAIN = address(demo, "/dev/plain/fugacity/PengRobinson/");
const INDEX = address(fugacity, "/api/");

const button = (page: Page) => page.locator(".varde-collapse-all");
const sections = (page: Page) => page.locator(".varde-section");
const opened = (page: Page) => page.locator(".varde-section[open]");
const section = (page: Page, title: string) => sections(page).filter({ has: page.getByRole("heading", { level: 2, name: title, exact: true }) });
/** Waits for the script, which is what shows the button. */
async function closeAll(page: Page): Promise<void> {
  await button(page).click();
  await expect(opened(page)).toHaveCount(0);
  await expect(button(page)).toHaveText("Expand all");
}

for (const [name, url] of Object.entries({ "a class": CLASS, "a topic": TOPIC, "a page without Starlight": PLAIN, "the page that lists everything": INDEX })) {
  test(`the button closes and opens all sections of ${name}`, async ({ page }) => {
    await open(page, url);
    const count = await sections(page).count();
    expect(count).toBeGreaterThan(2);
    await expect(opened(page)).toHaveCount(count - (await page.locator(".varde-collapsed").count()));
    await expect(button(page)).toHaveText("Collapse all");
    await closeAll(page);
    // The headings are what is left.
    await expect(page.locator(".varde").getByRole("heading", { level: 2 })).toHaveCount(count);
    for (const heading of await page.locator(".varde-section > summary > h2").all()) await expect(heading).toBeVisible();
    await expect(page.locator(".varde-section .varde-table").first()).toBeHidden();
    await button(page).click();
    await expect(opened(page)).toHaveCount(count);
    await expect(button(page)).toHaveText("Collapse all");
  });
}

test("the button says what it would do, also after sections were closed one by one", async ({ page }) => {
  await open(page, TOPIC);
  for (const summary of await page.locator(".varde-section > summary").all()) {
    await expect(button(page)).toHaveText("Collapse all");
    await summary.click();
  }
  await expect(button(page)).toHaveText("Expand all");
  await page.locator(".varde-section > summary").first().click();
  await expect(button(page)).toHaveText("Collapse all");
});

test("a page of functions has nothing to close", async ({ page }) => {
  await open(page, address(demo, "/api/fugacity/pressure/"));
  await expect(page.locator(".varde-symbol").first()).toBeVisible();
  await expect(page.locator(".varde-section, .varde-collapse-all")).toHaveCount(0);
});

test("the keyboard reaches the button and each heading, and one sees where it is", async ({ page }) => {
  await open(page, TOPIC);
  await page.locator(".varde").evaluate((element) => { element.tabIndex = -1; element.focus(); });
  await page.keyboard.press("Tab");
  await expect(button(page)).toBeFocused();
  await expect(button(page)).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Enter");
  await expect(opened(page)).toHaveCount(0);
  await expect(button(page)).toBeFocused();
  // What is closed is no stop.
  for (const summary of await page.locator(".varde-section > summary").all()) {
    await page.keyboard.press("Tab");
    await expect(summary).toBeFocused();
    await expect(summary).toHaveCSS("outline-style", "solid");
  }
  await page.keyboard.press("Space");
  await expect(opened(page)).toHaveCount(1);
  await expect(sections(page).last()).toHaveAttribute("open", "");
});

test.describe("a link into a closed section opens it:", () => {
  test.use({ viewport: SIZES.laptop });
  const contents = (page: Page, name: string) => page.locator("starlight-toc").getByRole("link", { name, exact: true });
  const constructor = (page: Page) => page.locator('section[aria-labelledby="PengRobinson"]');

  test("in the contents list, to a heading and to a function, also the same one again", async ({ page }) => {
    await open(page, CLASS);
    for (const again of [false, true]) {
      await closeAll(page);
      await contents(page, "Data members").click();
      await expect(section(page, "Data members"), String(again)).toHaveAttribute("open", "");
      await expect(opened(page)).toHaveCount(1);
      await expect(page.getByRole("heading", { name: "Data members", exact: true })).toBeInViewport();
    }
    for (const again of [false, true]) {
      await page.evaluate(() => scrollTo(0, 0));
      await closeAll(page);
      await contents(page, "PengRobinson").click();
      await expect(constructor(page), String(again)).toBeInViewport();
      await expect(opened(page)).toHaveCount(1);
    }
  });

  test("in the address, and with Back", async ({ page }) => {
    await open(page, `${CLASS}#part--private-members`);
    await expect(section(page, "Private members")).toHaveAttribute("open", "");
    await expect(page.getByRole("heading", { name: "Private members", exact: true })).toBeInViewport();
    await contents(page, "Data members").click();
    await expect(page).toHaveURL(/#part--data-members$/);
    await page.evaluate(() => scrollTo(0, 0));
    await closeAll(page);
    await page.goBack();
    await expect(section(page, "Private members")).toHaveAttribute("open", "");
    await expect(page.getByRole("heading", { name: "Private members", exact: true })).toBeInViewport();
  });

  test("not when it is opened in another tab", async ({ page, context }) => {
    await open(page, CLASS);
    await closeAll(page);
    const [other] = await Promise.all([context.waitForEvent("page"), contents(page, "Private members").click({ modifiers: ["ControlOrMeta"] })]);
    await expect(section(other, "Private members")).toHaveAttribute("open", "");
    await expect(opened(page)).toHaveCount(0);
  });

  test("in the results of the search", async ({ page }) => {
    await open(page, address(fugacity, "/api/fugacity/PengRobinson/"));
    await closeAll(page);
    await page.getByRole("button", { name: "Search" }).click();
    await page.getByPlaceholder("Search").fill("PengRobinson");
    await page.locator('.pagefind-ui__result a[href="/api/fugacity/PengRobinson/#PengRobinson"]').first().click();
    await expect(constructor(page)).toBeInViewport();
    await expect(opened(page)).toHaveCount(1);
  });
});

test("the contents list marks the section that one is in, not only its heading", async ({ page }) => {
  await page.setViewportSize(SIZES.laptop);
  await open(page, address(fugacity, "/api/fugacity/"));
  for (const title of ["Functions", "Classes"]) {
    await section(page, title).evaluate((element) => {
      const { top, height } = element.getBoundingClientRect();
      scrollTo(0, scrollY + top + height / 2);
    });
    await expect(page.locator('starlight-toc a[aria-current="true"]')).toHaveText(title);
  }
});

test.describe("on a phone", () => {
  test.use({ viewport: SIZES.phone, hasTouch: true });

  for (const [name, url] of Object.entries({ "a class": CLASS, "a topic": TOPIC, "a page without Starlight": PLAIN, "the page that lists everything": INDEX })) {
    test(`${name} becomes a short list, and a finger finds everything`, async ({ page }) => {
      await open(page, url);
      const height = () => page.evaluate(() => document.documentElement.scrollHeight);
      const before = await height();
      // Above and below the button that one sees.
      const box = await button(page).boundingBox();
      if (!box) throw new Error("There is no button");
      const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      for (const y of [middle.y - 21, middle.y + 21]) {
        const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.className, { x: middle.x, y });
        expect(hit).toBe("varde-collapse-all");
      }
      await page.touchscreen.tap(middle.x, middle.y + 20);
      await expect(opened(page)).toHaveCount(0);
      expect(await height()).toBeLessThan(before);
      expect(await sideways(page)).toEqual([]);
      const rows = await page.locator(".varde-section > summary").evaluateAll((list) => list.map((summary) => summary.getBoundingClientRect()).map(({ top, height }) => ({ top, height })));
      for (const [index, row] of rows.entries()) {
        expect(row.height).toBeGreaterThanOrEqual(44);
        const next = rows[index + 1];
        if (next) expect(next.top - row.top).toBeLessThan(80);
      }
    });
  }
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("everything is open, and each section can still be closed", async ({ page }) => {
    await page.goto(CLASS);
    await expect(button(page)).toBeHidden();
    const part = section(page, "Constructors");
    const box = page.locator('section[aria-labelledby="PengRobinson"]');
    await expect(box).toBeVisible();
    await part.locator("summary").click();
    await expect(box).toBeHidden();
  });
});

test("printing shows everything, also what is closed", async ({ page }) => {
  await open(page, CLASS);
  await closeAll(page);
  const heights = () => page.locator(".varde-section > :is(.varde-symbol, .varde-table)").evaluateAll((list) => list.map((element) => element.checkVisibility({ contentVisibilityAuto: true }) && element.getBoundingClientRect().height > 0));
  expect(new Set(await heights())).toEqual(new Set([false]));
  await page.emulateMedia({ media: "print" });
  expect(new Set(await heights())).toEqual(new Set([true]));
  await expect(button(page)).toBeHidden();
});

for (const mode of MODES) {
  for (const [size, viewport] of Object.entries({ phone: SIZES.phone, laptop: SIZES.laptop })) {
    test(`accessibility with closed sections, ${size}, ${mode}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: mode });
      await page.setViewportSize(viewport);
      for (const url of [CLASS, TOPIC, PLAIN, INDEX]) {
        await open(page, url);
        await closeAll(page);
        expect(await accessibility(page), url).toEqual([]);
      }
    });
  }
}
