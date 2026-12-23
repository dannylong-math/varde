/** Fugacity as input for our own tests: the pinned headers, and a copy with its property families marked. */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ResolvedOptions, parseOptions, type VardeOptions } from "../../src/core/options.ts";
import type { RawProgram } from "../../src/core/raw.ts";
import { fugacity } from "./tools.ts";

export const fugacityOptions = (changes: Partial<VardeOptions> = {}): ResolvedOptions => parseOptions({
  headers: ["include/**/*.hpp"], docs: ["docs/api-groups.dox"], namespaces: ["fugacity"],
  compile: { includes: ["include"], defines: ["FUGACITY_DOCUMENTATION"] }, ...changes,
});

/** By the name of the first function; `_dT`, `_dc` and `_dx` are the others. */
export const FAMILIES: Readonly<Record<string, string>> = {
  helmholtz: "Helmholtz energy", pressure: "Pressure", internal_energy: "Internal energy", enthalpy: "Enthalpy",
  entropy: "Entropy", gibbs: "Gibbs energy", dp_dc: "Pressure derivative by concentration",
  dp_dT: "Pressure derivative by temperature", cv: "Heat capacity at constant volume",
  cp: "Heat capacity at constant pressure", sound_speed_squared: "Speed of sound squared",
};

/** Puts each family in an `@name` block, in a copy of the headers in a temporary folder. The caller must delete it. */
export function tagFugacity({ decls, files }: RawProgram): string {
  const root = mkdtempSync(join(tmpdir(), "varde-fugacity-"));
  try {
    for (const folder of ["include", "docs"]) cpSync(join(fugacity(), folder), join(root, folder), { recursive: true });
    const edits = new Map<string, { offset: number; text: string }[]>();
    for (const [base, title] of Object.entries(FAMILIES)) {
      const names = ["", "_dT", "_dc", "_dx"].map((suffix) => `fugacity::calc_${base}${suffix}`);
      const members = decls.filter(({ qualifiedName }) => names.includes(qualifiedName));
      const [first] = members;
      const last = members.at(-1);
      if (!first || !last || members.length !== 8) throw new Error(`Expected 8 functions for ${base}, not ${members.length}`);
      const text = files.find(({ path }) => path === first.range.file)?.text ?? "";
      // The comment in front of the first function: all lines before it that start with `///`.
      const before = /(?:^[ \t]*\/\/\/.*\n)+$/m.exec(text.slice(0, first.range.start));
      if (!before) throw new Error(`calc_${base} has no comment`);
      const list = edits.get(first.range.file) ?? [];
      const open = `/// @name ${title}\n/// ${title} and its partial derivatives.\n/// @{\n\n`;
      list.push({ offset: before.index, text: open }, { offset: last.range.end, text: "\n\n/// @}" });
      edits.set(first.range.file, list);
    }
    for (const [file, list] of edits) {
      const path = join(root, file);
      const text = list.toSorted((a, b) => b.offset - a.offset)
        .reduce((result, edit) => result.slice(0, edit.offset) + edit.text + result.slice(edit.offset), readFileSync(path, "utf8"));
      writeFileSync(path, text);
    }
    return root;
  } catch (error) {
    rmSync(root, { recursive: true });
    throw error;
  }
}
