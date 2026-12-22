/**
 * The rules of SPEC.md sections 9.2 and 11.7, measured on a page. Each check returns what is wrong, so that a test
 * can also break a rule on purpose and see that the check notices.
 */
import type { Page } from "@playwright/test";

/** Rules 1 and 6: a labelled `<section>` with a border on all sides and a header bar that shows the name. */
export const boxes = (page: Page, names: string[]) =>
  page.evaluate((names) => {
    const problems: string[] = [];
    const sections = [...document.querySelectorAll<HTMLElement>(".varde-symbol")];
    const shown = sections.map((section) => document.getElementById(section.getAttribute("aria-labelledby") ?? "")?.textContent.trim());
    if (JSON.stringify(shown) !== JSON.stringify(names)) problems.push(`Sections: ${shown.join(", ")}`);
    const page = getComputedStyle(document.body).backgroundColor;
    for (const section of sections) {
      const name = section.getAttribute("aria-labelledby") ?? "";
      if (section.tagName !== "SECTION") problems.push(`${name} is a ${section.tagName}`);
      const style = getComputedStyle(section);
      for (const side of ["Top", "Right", "Bottom", "Left"] as const) {
        const isVisible = parseFloat(style[`border${side}Width`]) >= 1 && style[`border${side}Style`] === "solid";
        const color = style[`border${side}Color`];
        if (!isVisible || color === page || /, 0\)$/.test(color)) problems.push(`${name} has no border: ${side}`);
      }
      const bar = section.querySelector<HTMLElement>(".varde-symbol__bar");
      if (!bar || getComputedStyle(bar).backgroundColor === page) problems.push(`${name} has no header bar`);
      else if (bar.getBoundingClientRect().height < 24 || getComputedStyle(bar).visibility !== "visible") {
        problems.push(`The header bar of ${name} can't be seen`);
      }
    }
    return problems;
  }, names);

/** Rule 2: everything is inside its section, and the sections don't overlap, nor do the parts inside them. */
export const overlaps = (page: Page) =>
  page.evaluate(() => {
    const problems: string[] = [];
    const cross = (a: DOMRect, b: DOMRect) =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    const sections = [...document.querySelectorAll<HTMLElement>(".varde-symbol")].filter((section) => section.offsetHeight > 0);
    sections.forEach((section, index) => {
      const name = section.getAttribute("aria-labelledby") ?? "";
      const box = section.getBoundingClientRect();
      for (const other of sections.slice(index + 1)) {
        if (cross(box, other.getBoundingClientRect())) problems.push(`${name} overlaps ${other.getAttribute("aria-labelledby") ?? ""}`);
      }
      for (const element of section.querySelectorAll<HTMLElement>("*")) {
        // What scrolls sideways goes beyond its own box, but isn't shown there.
        // Formulas are there a second time for screen readers.
        if (element.closest(".varde-hidden, .katex-mathml") || element.parentElement?.closest(".varde-scroll")) continue;
        const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
        if (width === 0 || height === 0) continue;
        if (left < box.left - 1 || right > box.right + 1 || top < box.top - 1 || bottom > box.bottom + 1) {
          problems.push(`${element.tagName}.${element.className} sticks out of ${name}`);
        }
      }
      const isStuck = (part: Element) => part.classList.contains("varde-symbol__bar");
      const parts = [
        ...section.querySelectorAll(".varde-symbol__bar, .varde-signature, .varde-text > *, .varde-table tr > *, .varde-source"),
      ].filter((part) => (part as HTMLElement).offsetHeight > 0);
      parts.forEach((part, at) => {
        for (const other of parts.slice(at + 1)) {
          if (part.contains(other) || other.contains(part) || isStuck(part) !== isStuck(other) && scrollY > 0) continue;
          if (cross(part.getBoundingClientRect(), other.getBoundingClientRect())) {
            problems.push(`In ${name}, ${part.className || part.tagName} overlaps ${other.className || other.tagName}`);
          }
        }
      });
    });
    return problems;
  });

/** Rule 3: the space between two functions, and the largest space inside one. In pixels, between what one can see. */
export const gaps = (page: Page) =>
  page.evaluate(() => {
    const sections = [...document.querySelectorAll<HTMLElement>(".varde-symbol")].filter((section) => section.offsetHeight > 0);
    let inside = { size: 0, where: "" };
    for (const section of sections) {
      const box = section.getBoundingClientRect();
      const rows: [number, number][] = [];
      const see = ({ top, bottom, height }: DOMRect) => height > 0 && rows.push([top, bottom]);
      const walker = document.createTreeWalker(section, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim() || node.parentElement?.closest(".varde-hidden, .katex-mathml")) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) see(rect);
      }
      for (const element of section.querySelectorAll<HTMLElement>("*")) {
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        const hasBackground = !/, 0\)$|transparent/.test(style.backgroundColor);
        if (element.tagName === "IMG" || hasBackground) see(rect);
        // Lines separate things too.
        if (parseFloat(style.borderTopWidth) > 0 && rect.height > 0) rows.push([rect.top, rect.top + 1]);
        if (parseFloat(style.borderBottomWidth) > 0 && rect.height > 0) rows.push([rect.bottom - 1, rect.bottom]);
      }
      let end = box.top;
      for (const [top, bottom] of [...rows.sort((a, b) => a[0] - b[0]), [box.bottom, box.bottom] as const]) {
        if (top - end > inside.size) inside = { size: top - end, where: `${section.getAttribute("aria-labelledby") ?? ""} at ${Math.round(end - box.top)}px` };
        end = Math.max(end, bottom);
      }
    }
    const between = sections.slice(1).map((section, index) => section.getBoundingClientRect().top - (sections[index]?.getBoundingClientRect().bottom ?? 0));
    return { inside, between: Math.min(...between) };
  });

export async function gapRule(page: Page): Promise<string[]> {
  const { inside, between } = await gaps(page);
  return between >= 2 * inside.size ? [] : [`${between}px between functions, but ${inside.size}px in ${inside.where}`];
}

/** Rules 4 and 5: in the middle of each long section, its name is at the top and marked in the contents list. */
export async function names(page: Page, { contents }: { contents: boolean }): Promise<string[]> {
  const problems: string[] = [];
  const sections = page.locator(".varde-symbol");
  let checked = 0;
  for (const section of await sections.all()) {
    const box = await section.evaluate((element: HTMLElement) => ({ height: element.offsetHeight, top: element.getBoundingClientRect().top + scrollY }));
    if (box.height < 350) continue;
    const middle = box.top + box.height / 2;
    // The last one may be too close to the end of the page.
    if ((await page.evaluate((top) => (scrollTo(0, top), scrollY - top), middle)) < -box.height / 4) continue;
    checked++;
    const title = (await section.locator(".varde-symbol__bar").textContent())?.trim() ?? "";
    const seen = await section.evaluate((element) => {
      const bar = element.querySelector(".varde-symbol__bar")?.getBoundingClientRect();
      const fixed = [...document.querySelectorAll("header, mobile-starlight-toc nav")]
        .filter((part) => getComputedStyle(part).position === "fixed")
        .map((part) => part.getBoundingClientRect().bottom);
      if (!bar) return null;
      // Only the end of a very long name stays.
      const top = Math.max(0, ...fixed);
      const shown = bar.bottom - Math.max(top, bar.top);
      const hit = document.elementFromPoint(bar.left + 30, bar.bottom - Math.min(shown, bar.height) / 2);
      return { offset: bar.top - top, shown, height: bar.height, isOnTop: Boolean(hit?.closest(".varde-symbol__bar")) };
    });
    // Starlight's own bars overlap by one pixel. Two lines are 65 pixels high, and 57 without the space above.
    if (!seen || seen.offset > 1.5 || seen.shown < Math.min(seen.height, 57) - 1.5 || seen.shown > 66 || !seen.isOnTop) problems.push(`The name ${title} is not at the top: ${JSON.stringify(seen)}`);
    if (!contents) continue;
    const isMarked = async () => {
      const marked = await page.locator(':is(starlight-toc, mobile-starlight-toc) a[aria-current="true"]').allTextContents();
      return marked.length > 0 && marked.every((text) => text.trim() === title);
    };
    for (let attempt = 0; attempt < 20 && !(await isMarked()); attempt++) await page.waitForTimeout(50);
    if (!(await isMarked())) problems.push(`The contents list does not mark ${title}`);
  }
  if (checked === 0) problems.push("No section is long enough to check");
  return problems;
}

/** Nothing makes the whole page scroll sideways. */
export const sideways = (page: Page) =>
  page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    return scrollWidth <= clientWidth ? [] : [`The page is ${scrollWidth}px wide in a window of ${clientWidth}px`];
  });
