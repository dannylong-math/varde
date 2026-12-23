/// <reference lib="dom" />
/**
 * Shows on each page of the development server what is wrong with the live preview, in a corner, so that the page
 * can still be read. Also reloads a page that has missed a change while it was being loaded. Not in a built site.
 */
import type { Notice } from "./live.ts";

const STYLE = `
  :host {
    position: fixed;
    inset: auto 1rem 1rem auto;
    z-index: 1000;
    max-width: min(40rem, calc(100vw - 2rem));
    color: var(--varde-color-text, CanvasText);
    font: 0.875rem/1.5 var(--varde-font-interface, system-ui);
  }
  section {
    margin-block-start: 0.5rem;
    padding: 0.75rem 1rem;
    border: 1px solid var(--varde-color-boundary, CanvasText);
    border-inline-start: 4px solid var(--varde-color-warning, CanvasText);
    background: var(--varde-color-background, Canvas);
  }
  p {
    margin: 0;
    font-weight: 600;
  }
  pre {
    max-height: 40vh;
    margin: 0.5rem 0 0;
    overflow: auto;
    font: 0.8125rem/1.5 var(--varde-font-code, monospace);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
`;

const host = document.createElement("varde-notices");
host.setAttribute("role", "status");
const root = host.attachShadow({ mode: "open" });

function show(notices: Notice[]): void {
  const style = document.createElement("style");
  style.textContent = STYLE;
  const sections = notices.map(({ title, lines }) => {
    const section = document.createElement("section");
    const heading = document.createElement("p");
    heading.textContent = title;
    section.append(heading);
    if (lines.length > 0) {
      const code = document.createElement("pre");
      code.textContent = lines.join("\n");
      section.append(code);
    }
    return section;
  });
  root.replaceChildren(style, ...sections);
}

if (import.meta.hot) {
  document.body.append(host);
  // `<ClientRouter />` puts another body in the place of this one, and does not load this file again.
  document.addEventListener("astro:after-swap", () => document.body.append(host));
  import.meta.hot.on("varde:notices", show);
  // From the middleware. Browsers hide it on addresses other than localhost without HTTPS.
  const [navigation] = performance.getEntriesByType("navigation") as Partial<PerformanceNavigationTiming>[];
  const known = navigation?.serverTiming?.find(({ name }) => name === "varde")?.duration;
  import.meta.hot.on("varde:reloads", (count: number) => {
    if (known !== undefined && known !== count) location.reload();
  });
  import.meta.hot.send("varde:hello");
}
