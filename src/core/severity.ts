/**
 * Decides which problems make a command or a build fail. Everything that needs to know asks here.
 *
 * - An `error` always fails: the result can't be trusted.
 * - A `warning` fails only in strict mode, which is the option `strict`: always, never, or in CI only.
 */
import type { Problem, RuleName } from "./model.ts";
import type { ResolvedOptions } from "./options.ts";

/** Warnings that never fail, because the header need not be wrong: SPEC.md section 10.1. The last two are about the site. */
const ADVICE: ReadonlySet<RuleName> = new Set(["unhandled-declaration", "left-out", "low-contrast", "missing-source"]);

/** Services for CI set `CI`, usually to `true`. */
export const isCI = ({ CI = "" }: Readonly<Record<string, string | undefined>>): boolean => !["", "0", "false"].includes(CI.toLowerCase());

/** Whether warnings count as errors. */
export const isStrict = ({ strict }: Pick<ResolvedOptions, "strict">, isCI: boolean): boolean => strict === "always" || (strict === "ci" && isCI);

export const isFailure = ({ rule, severity }: Pick<Problem, "rule" | "severity">, strict: boolean): boolean =>
  severity === "error" || (strict && !ADVICE.has(rule));
