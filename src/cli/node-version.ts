/**
 * The first check, and how checks are shown. `main.ts` runs this before it loads anything else, because the rest
 * does not load on an old Node. So this file must not import anything.
 */

/** Astro 7.5.3 needs this. */
export const OLDEST_NODE = "22.23.4";

export interface Check {
  name: string;
  /** `skipped` means that an earlier failure made the check impossible. */
  status: "ok" | "failed" | "skipped";
  detail: string;
  fix?: string;
}

export function checkNode(version: string): Check {
  const [current, oldest] = [version, OLDEST_NODE].map((text) => text.split(".").map(Number)) as [number[], number[]];
  const difference = current.map((part, i) => part - (oldest[i] as number)).find((part) => part !== 0) ?? 0;
  return difference >= 0
    ? {
        name: "Node",
        status: "ok",
        // Bun reports the version of Node that it imitates.
        detail: process.versions.bun ? `${version} (Bun ${process.versions.bun})` : version,
      }
    : {
        name: "Node",
        status: "failed",
        detail: `${version} is too old; ${OLDEST_NODE} or newer is needed`,
        fix: "nvm install 24",
      };
}

/** The report as text, one check per line with details and fixes below it. */
export function formatChecks(checks: readonly Check[]): string {
  const marks = { ok: "✓", failed: "✗", skipped: "-" };
  const indent = (text: string): string => text.replaceAll("\n", "\n    ");
  const lines = checks.flatMap(({ name, status, detail, fix }) => [
    `${marks[status]} ${name}: ${indent(detail)}`,
    ...(fix ? [`    Fix: ${indent(fix)}`] : []),
  ]);
  const failed = checks.filter((check) => check.status === "failed").length;
  lines.push("", failed === 0 ? "Everything works." : `${failed} ${failed === 1 ? "problem" : "problems"} found.`);
  return lines.join("\n");
}
