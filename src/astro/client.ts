/// <reference lib="dom" />
/** The little that a page needs a browser for. Without it, everything can still be read. */

/** Marks a box when some of it is hidden behind its right edge. */
function markHidden(target: Element): void {
  target.toggleAttribute("data-more", target.scrollLeft + target.clientWidth < target.scrollWidth - 1);
}

/** Boxes that scroll sideways need a place in the tab order, but only when there is something to scroll. */
const observer = new ResizeObserver((entries) => {
  for (const { target } of entries) {
    if (target.scrollWidth > target.clientWidth) {
      target.setAttribute("tabindex", "0");
      target.setAttribute("role", "group");
      target.setAttribute("aria-label", `${target.getAttribute("data-label") ?? "Content"}, scrolls sideways`);
    } else {
      for (const name of ["tabindex", "role", "aria-label"]) target.removeAttribute(name);
    }
    markHidden(target);
  }
});
for (const element of document.querySelectorAll(".varde-scroll")) {
  observer.observe(element);
  element.addEventListener("scroll", () => markHidden(element), { passive: true });
}

/** A link to something in a collapsed part has to open it; not every browser does that. */
function reveal(): void {
  const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
  const closed = target?.closest("details:not([open])");
  if (!target || !closed) return;
  closed.setAttribute("open", "");
  target.scrollIntoView();
}
addEventListener("hashchange", reveal);
reveal();
