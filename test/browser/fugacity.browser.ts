// The whole documentation of Fugacity in a browser: SPEC.md section 11.7. `scripts/build-fugacity.js` builds it.
import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { FUGACITY_SITES } from "../fugacity/sites.js";
import { FAMILIES } from "../support/fugacity.ts";
import { boxes, gapRule, names, overlaps, sideways } from "./checks.ts";
import { accessibility, address, MODES, open, SIZES, test } from "./support.ts";

const [article, neutral, , families] = FUGACITY_SITES;
type Site = (typeof FUGACITY_SITES)[number];

const folderOf = (site: Site) => fileURLToPath(new URL(`../fugacity/dist/${site.name}/`, import.meta.url));
/** Paths of all API pages of a site, below its base. */
const pagesOf = (site: Site) =>
  globSync("api/**/index.html", { cwd: folderOf(site) }).map((path) => `/${path.replace(/index\.html$/, "")}`).sort();

/** One page of each kind, and the longest ones. */
const KINDS = [
  "/api/", "/api/topics/core/", "/api/fugacity/", "/api/global/", "/api/fugacity/EquationOfState/", "/api/fugacity/calc_pressure/",
  "/api/fugacity/PengRobinson/", "/api/fugacity/PengRobinson/SpeciesInput/", "/api/fugacity/BaseCubic/",
];
const GUIDES = ["/guides/tutorial/", "/guides/concepts/", "/guides/implementing-a-new-eos/", "/guides/getting-started/"];
const kindsOf = (site: Site) => [...(site.isTagged ? ["/api/", "/api/topics/core/", "/api/fugacity/pressure/"] : KINDS), ...GUIDES];

for (const site of FUGACITY_SITES) {
  for (const [size, viewport] of Object.entries(SIZES)) {
    test.describe(`Fugacity ${site.name}, ${size}`, () => {
      test.use({ viewport });

      // In groups, because a browser page for each would take longer than the checks.
      const pages = pagesOf(site);
      const GROUPS = 6;
      for (let group = 0; group < GROUPS; group++) {
        test(`all pages, part ${group + 1}`, async ({ page }) => {
          test.setTimeout(120_000);
          for (const path of pages.filter((_, at) => at % GROUPS === group)) {
            await open(page, address(site, path));
            const count = await page.locator(".varde-symbol").count();
            const found = [...(await overlaps(page)), ...(await sideways(page)), ...(count > 1 ? await gapRule(page) : [])];
            expect(found, path).toEqual([]);
          }
        });
      }

      test("the guides fit the screen", async ({ page }) => {
        for (const path of GUIDES) {
          await open(page, address(site, path));
          expect([...(await overlaps(page)), ...(await sideways(page))], path).toEqual([]);
        }
      });

      for (const mode of MODES) {
        test(`accessibility, ${mode}`, async ({ page }) => {
          test.setTimeout(120_000);
          await page.emulateMedia({ colorScheme: mode });
          for (const path of kindsOf(site)) {
            await open(page, address(site, path));
            expect(await accessibility(page), path).toEqual([]);
          }
        });
      }

      test("the menu shows where one is, and leads to everything", async ({ page }) => {
        const current = site.isTagged ? "/api/fugacity/pressure/" : "/api/fugacity/calc_pressure/";
        await open(page, address(site, current));
        if (size === "phone") await page.getByRole("button", { name: "Menu" }).click();
        const link = page.locator('nav.sidebar a[aria-current="page"]');
        await expect(link).toHaveText(site.isTagged ? "Pressure" : "calc_pressure");
        await expect(link).toBeVisible();
        await page.locator("nav.sidebar summary", { hasText: "Residual models" }).click();
        await page.locator("nav.sidebar").getByRole("link", { name: "PengRobinson", exact: true }).click();
        await expect(page.getByRole("heading", { level: 1 })).toHaveText("fugacity::PengRobinson");
      });
    });
  }

  test(`Fugacity ${site.name}: every link and anchor inside the site exists`, async ({ request }) => {
    const pages = new Map<string, Set<string> | null>();
    const read = async (url: string) => {
      const known = pages.get(url);
      if (known !== undefined) return known;
      const response = await request.get(url);
      const ids = response.ok() ? new Set([...(await response.text()).matchAll(/\sid="([^"]*)"/g)].map((match) => match[1] ?? "")) : null;
      pages.set(url, ids);
      return ids;
    };
    const targets = new Set<string>();
    for (const path of ["/", ...GUIDES, ...pagesOf(site)]) {
      const start = address(site, path);
      const response = await request.get(start);
      expect(response.status(), path).toBe(200);
      for (const [, href = ""] of (await response.text()).matchAll(/<a\s[^>]*?href="([^"]*)"/g)) {
        const url = new URL(href.replaceAll("&#38;", "&"), start);
        if (url.origin === new URL(start).origin) targets.add(url.href);
      }
    }
    const missing: string[] = [];
    for (const target of targets) {
      const url = new URL(target);
      const anchor = decodeURIComponent(url.hash.slice(1));
      url.hash = "";
      const ids = await read(url.href);
      if (ids === null || (anchor !== "" && !ids.has(anchor))) missing.push(target);
    }
    expect(missing).toEqual([]);
    expect(targets.size).toBeGreaterThan(100);
  });
}

test("the sidebar is the same on every page, but for the page that is open", () => {
  const sidebars = new Set(pagesOf(article).map((path) => {
    const html = readFileSync(`${folderOf(article)}${path}index.html`, "utf8");
    const sidebar = /<nav class="sidebar[^]*?<\/nav>/.exec(html)?.[0] ?? "";
    expect(sidebar).toContain("Residual models");
    return [...sidebar.matchAll(/href="([^"]*)"/g)].map((match) => match[1]).join(" ");
  }));
  expect(sidebars.size).toBe(1);
});

for (const [size, viewport] of Object.entries(SIZES)) {
  test.describe(`the box of a function, ${size}`, () => {
    test.use({ viewport });

    test("has a border, and a name that stays in view", async ({ page }) => {
      await open(page, address(families, "/api/fugacity/pressure/"));
      expect(await boxes(page, ["calc_pressure", "calc_pressure_dT", "calc_pressure_dc", "calc_pressure_dx"])).toEqual([]);
      expect(await names(page, { contents: true })).toEqual([]);
      await open(page, address(article, "/api/fugacity/BaseCubic/"));
      expect(await names(page, { contents: true })).toEqual([]);
    });
  });
}

test("punctuation stays on the line of the formula before it", async ({ page }) => {
  let count = 0;
  for (const width of [320, 350, 380, 410, 440, 470]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/api/", "/api/fugacity/xlnx/", "/api/fugacity/BaseCubic/"]) {
      await open(page, address(article, path));
      const tails = await page.locator(".varde-formula").evaluateAll((list) => list.filter((element) => element.checkVisibility()).map((element) => {
        const range = document.createRange();
        range.selectNodeContents(element.lastChild as Node);
        const last = [...element.querySelectorAll(".katex-html > .katex-base")].at(-1)?.getBoundingClientRect();
        return { text: element.textContent, isBeside: range.getBoundingClientRect().left >= (last?.right ?? Infinity) - 1 };
      }));
      count += tails.length;
      expect(tails.filter(({ isBeside }) => !isBeside), `${path} at ${width}px`).toEqual([]);
      expect(await sideways(page), `${path} at ${width}px`).toEqual([]);
    }
  }
  expect(count).toBeGreaterThan(100);
});

test("examples on the first page can be scrolled with the keyboard too", async ({ page }) => {
  await page.setViewportSize({ width: 240, height: 900 });
  await open(page, address(article, "/api/"));
  await expect(page.locator(".varde-code").first()).toHaveAttribute("tabindex", "0");
});

test("the sidebar breaks a specialisation between its arguments", async ({ page }) => {
  await page.setViewportSize(SIZES.laptop);
  await open(page, address(article, "/api/fugacity/BaseEoS-std-dynamic_extent/"));
  const label = page.locator('nav.sidebar a[aria-current="page"] span').first();
  const lines = await label.evaluate((element) => {
    const node = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode() as Text;
    const range = document.createRange();
    const found = new Map<number, string>();
    for (let at = 0; at < node.length; at++) {
      range.setStart(node, at);
      range.setEnd(node, at + 1);
      const top = Math.round(range.getBoundingClientRect().top);
      found.set(top, (found.get(top) ?? "") + node.data.charAt(at));
    }
    return [...found.values()].map((line) => line.replaceAll("\u200b", "").trim()).filter(Boolean);
  });
  for (const line of lines) expect(line).toMatch(/^(BaseEoS<|(BaseEoS<)?std::|((BaseEoS<)?std::)?dynamic_extent>)$/);
});

test("the families that the headers mark have a page each", async ({ page }) => {
  await open(page, address(families, "/api/"));
  const table = page.getByRole("table", { name: "Function families" });
  await expect(table.getByRole("rowheader")).toHaveText(Object.values(FAMILIES), { useInnerText: true });
});

test("links to the source lead to the commit that the headers are from", async ({ page }) => {
  await open(page, address(article, "/api/fugacity/PengRobinson/"));
  const source = page.locator(".varde-declared .varde-source a");
  await expect(source).toHaveAttribute("href", /^https:\/\/github\.com\/dannylong-math\/fugacity\/blob\/5d25e4d[0-9a-f]{33}\/include\/fugacity\/residual_models\/peng_robinson\.hpp#L98$/);
});

test.describe("the search", () => {
  const search = async (page: Page, site: Site, text: string) => {
    await open(page, address(site, "/"));
    await page.getByRole("button", { name: "Search" }).click();
    await page.getByPlaceholder("Search").fill(text);
    const first = page.locator(".pagefind-ui__result").first();
    // Results of what had been typed before are replaced.
    await expect(page.locator(".pagefind-ui__message")).toContainText(`for ${text}`);
    await expect(first).toBeVisible();
    return first;
  };

  // [what someone types, title of the first page, address of a part that the result links to]
  const CASES: [Site, string, string, string][] = [
    [article, "calc_pressure", "fugacity::calc_pressure", "/api/fugacity/calc_pressure/#calc_pressure"],
    [article, "calc_pressure_dT", "fugacity::calc_pressure_dT", "/api/fugacity/calc_pressure_dT/#calc_pressure_dT"],
    [article, "PengRobinson", "fugacity::PengRobinson", "/api/fugacity/PengRobinson/#_top"],
    [article, "fugacity::PengRobinson", "fugacity::PengRobinson", "/api/fugacity/PengRobinson/#_top"],
    [article, "fugacity::calc_pressure", "fugacity::calc_pressure", "/api/fugacity/calc_pressure/#calc_pressure"],
    [article, "Nasa7::SpeciesInput", "fugacity::Nasa7::SpeciesInput", "/api/fugacity/Nasa7/SpeciesInput/#_top"],
    [article, "Nasa7::calc_partial_helmholtz", "fugacity::Nasa7", "/api/fugacity/Nasa7/#calc_partial_helmholtz"],
    [article, "FUGACITY_ASSERT", "Core API", "/api/topics/core/#FUGACITY_ASSERT"],
    [article, "calc_dp_dc_dT", "fugacity::calc_dp_dc_dT", "/api/fugacity/calc_dp_dc_dT/#calc_dp_dc_dT"],
    [neutral, "calc_pressure", "fugacity::calc_pressure", "/fugacity/api/fugacity/calc_pressure/#calc_pressure"],
    [families, "calc_pressure", "Pressure", "/api/fugacity/pressure/#calc_pressure"],
    [families, "calc_pressure_dT", "Pressure", "/api/fugacity/pressure/#calc_pressure_dT"],
    [families, "Pressure", "Pressure", "/api/fugacity/pressure/#calc_pressure"],
  ];
  for (const [site, text, title, url] of CASES) {
    test(`${site.name}: ${text}`, async ({ page }) => {
      const first = await search(page, site, text);
      await expect(first.locator(".pagefind-ui__result-title:not(.pagefind-ui__result-nested *)").first()).toHaveText(title);
      const link = first.locator(`a[href="${url}"]`).first();
      await expect(link).toBeVisible();
      await link.click();
      const { hash } = new URL(url, "http://site.invalid");
      await expect(page).toHaveURL(new RegExp(`${url.replace(/[#/]/g, "\\$&")}$`));
      await expect(page.locator(hash)).toBeInViewport();
    });
  }

  for (const hidden of ["fast_pow", "critical_a", "enzyme_dup"]) {
    test(`does not find ${hidden}, which is hidden`, async ({ page }) => {
      await open(page, address(article, "/"));
      await page.getByRole("button", { name: "Search" }).click();
      await page.getByPlaceholder("Search").fill(hidden);
      await expect(page.locator(".pagefind-ui__message")).toContainText(`for ${hidden}`);
      for (const text of await page.locator(".pagefind-ui__result").allTextContents()) expect(text).not.toContain(hidden);
    });
  }
});

for (const site of [article, neutral, families]) {
  test(`${site.name}: the tutorial leads to the reference and back`, async ({ page }) => {
    await open(page, address(site, "/guides/tutorial/"));
    await page.locator("main").getByRole("link", { name: "fugacity::PengRobinson" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("fugacity::PengRobinson");
    await page.locator(".varde-backlinks").getByRole("link", { name: "Model and property tutorial" }).click();
    await expect(page).toHaveURL(address(site, "/guides/tutorial/"));
    const embed = page.locator(".varde-embed");
    await expect(embed.locator(".varde-signature")).toHaveCount(1);
    await embed.getByRole("link", { name: "fugacity::calc_pressure" }).click();
    await expect(page.locator(new URL(page.url()).hash)).toBeInViewport();
  });
}
