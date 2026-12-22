import type { Heading } from "./outline.ts";

/** What the layout around the API pages gets. The page itself is in its default slot. */
export interface LayoutProps {
  title: string;
  /** Whether the title is a C++ name, and not words. */
  isName: boolean;
  /** For a contents list. */
  headings: Heading[];
  /** Address of the page that lists all others. */
  indexUrl: string;
}
