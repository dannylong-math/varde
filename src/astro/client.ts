/// <reference lib="dom" />
/** The little that a page needs a browser for. Without it, everything can still be read. */

/** Marks a box when some of it is hidden behind its right edge. */
function markHidden(target: Element): void {
  target.toggleAttribute("data-more", target.scrollLeft + target.clientWidth < target.scrollWidth - 1);
}

/** Boxes that scroll sideways need a place in the tab order, but only when there is something to scroll. */
function measure(target: Element): void {
  if (target.scrollWidth > target.clientWidth) {
    target.setAttribute("tabindex", "0");
    target.setAttribute("role", "group");
    target.setAttribute("aria-label", `${target.getAttribute("data-label") ?? "Content"}, scrolls sideways`);
  } else {
    for (const name of ["tabindex", "role", "aria-label"]) target.removeAttribute(name);
  }
  markHidden(target);
}
const boxes = [...document.querySelectorAll(".varde-scroll")];
const boxObserver = new ResizeObserver((entries) => entries.forEach(({ target }) => measure(target)));
for (const element of boxes) {
  boxObserver.observe(element);
  element.addEventListener("scroll", () => markHidden(element), { passive: true });
}
// A font that arrives later changes the content, but not the size of the box.
document.fonts.addEventListener("loadingdone", () => boxes.forEach(measure));

/**
 * A very long name makes a high bar, which would cover much of a phone while it sticks to the top. So only its last
 * two lines stay there, and the ones before them scroll away. The end is where names such as `f_dT` and `f_dx` differ.
 */
const barObserver = new ResizeObserver((entries) => {
  for (const { target } of entries) {
    const { lineHeight, paddingBlockEnd } = getComputedStyle(target);
    const kept = 2 * parseFloat(lineHeight) + parseFloat(paddingBlockEnd) + 3;
    const { height } = target.getBoundingClientRect();
    // Two lines with all their padding stay as they are.
    const hidden = height > kept + parseFloat(paddingBlockEnd) ? height - kept : 0;
    (target as HTMLElement).style.setProperty("--varde-bar-hidden", `${hidden}px`);
  }
});
for (const bar of document.querySelectorAll(".varde-symbol__bar")) barObserver.observe(bar);

const sections = (): HTMLDetailsElement[] => [...document.querySelectorAll<HTMLDetailsElement>(".varde > .varde-section")];
const isAnyOpen = (): boolean => sections().some(({ open }) => open);

/** The button that closes all sections says what it would do now, also after a reader has closed the last one alone. */
function label(): void {
  const button = document.querySelector<HTMLElement>(".varde-collapse-all");
  if (!button) return;
  button.textContent = isAnyOpen() ? "Collapse all" : "Expand all";
  button.hidden = false;
}

/** Opens what is closed around the target of a link, and returns the target if something was. */
function openAround(hash: string, page: Document): Element | null {
  let id = hash.slice(1);
  try {
    id = decodeURIComponent(id);
  } catch {
    // Not every address that people type is well formed.
  }
  const target = page.getElementById(id);
  let isHidden = false;
  for (let closed = target?.closest("details:not([open])"); closed; closed = closed.parentElement?.closest("details:not([open])")) {
    closed.setAttribute("open", "");
    isHidden = true;
  }
  return isHidden ? target : null;
}

/** Browsers don't do this for the heading of a closed section. */
function reveal(hash: string): void {
  openAround(hash, document)?.scrollIntoView();
}

// On the document, because `<ClientRouter />` puts other pages in the place of this one, and does not load this file again.
document.addEventListener("click", (event) => {
  if (!(event.target instanceof Element)) return;
  if (event.target.closest(".varde-collapse-all")) {
    const open = !isAnyOpen();
    for (const section of sections()) section.open = open;
    return;
  }
  // The address may be the same as before, and then nothing else tells that a link was used.
  const link = event.target.closest<HTMLAnchorElement>("a[href*='#']");
  const isElsewhere = event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;
  if (link && !isElsewhere && link.href.split("#")[0] === location.href.split("#")[0]) reveal(link.hash);
});
document.addEventListener("toggle", label, true);
addEventListener("hashchange", () => reveal(location.hash));
// Astro scrolls to the target itself, or with Back to where the reader was. So the page needs its full height before.
document.addEventListener("astro:before-swap", ({ to, newDocument }) => void openAround(to.hash, newDocument));
document.addEventListener("astro:after-swap", label);

/**
 * The development server loads the page again at each save. What the reader has closed or opened stays so then, also
 * if the address leads there. Returns whether there was something to keep.
 */
function keepSections(): boolean {
  const KEY = "varde-sections";
  addEventListener("pagehide", () => {
    const states = sections().map((section) => [section.querySelector("h2")?.id, section.open]);
    sessionStorage.setItem(KEY, JSON.stringify({ page: location.pathname, states }));
  });
  const [navigation] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  if (navigation?.type !== "reload") return false;
  const { page, states } = JSON.parse(sessionStorage.getItem(KEY) ?? "{}") as { page?: string; states?: [string, boolean][] };
  // Not every page has this script, so what was kept last can be from another one. Their sections have the same ids.
  const kept = new Map(page === location.pathname ? states : []);
  for (const section of sections()) section.open = kept.get(section.querySelector("h2")?.id ?? "") ?? section.open;
  return kept.size > 0;
}
if (!import.meta.hot || !keepSections()) reveal(location.hash);
label();
