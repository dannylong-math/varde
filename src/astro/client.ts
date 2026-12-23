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

/** A link to something in a collapsed part has to open it; not every browser does that. */
function reveal(): void {
  let id = location.hash.slice(1);
  try {
    id = decodeURIComponent(id);
  } catch {
    // Not every address that people type is well formed.
  }
  const target = document.getElementById(id);
  const closed = target?.closest("details:not([open])");
  if (!target || !closed) return;
  closed.setAttribute("open", "");
  target.scrollIntoView();
}
addEventListener("hashchange", reveal);
reveal();
