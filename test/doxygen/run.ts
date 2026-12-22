/** Runs the pinned Doxygen on some headers and returns its XML. */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { doxygen } from "../support/tools.ts";
import { TAB_SIZE } from "./comparable.ts";

export const DOXYGEN_VERSION = "1.18.0";

export interface DoxygenInput {
  /** All other paths may be relative to this folder. */
  root: string;
  headers: string[];
  /** Files with only comments, such as `docs/api-groups.dox`. */
  docFiles?: string[];
  includes?: string[];
  defines?: string[];
  /** Folders in which `@snippet` looks for files. */
  examples?: string[];
}

export interface DoxygenOutput {
  /** Contents of the XML files by name, such as `namespacefugacity.xml`. Without the index. */
  xml: Record<string, string>;
  /** What Doxygen printed on standard error. Undocumented symbols are reported here too. */
  warnings: string;
}

/** The program, after checking its version. The comparison is only valid for the version it was written for. */
function checkedProgram(): string {
  const program = doxygen();
  const version = execFileSync(program, ["--version"], { encoding: "utf8" }).trim();
  if (version.split(" ")[0] !== DOXYGEN_VERSION) {
    throw new Error(`${program} is Doxygen ${version}, but the comparison needs exactly ${DOXYGEN_VERSION}`);
  }
  return program;
}

const quote = (value: string): string => `"${value.replaceAll('"', '\\"')}"`;

function doxyfile(input: DoxygenInput, output: string): string {
  const paths = (list: string[] = []): string => list.map((path) => quote(resolve(input.root, path))).join(" ");
  const settings: Record<string, string> = {
    PROJECT_NAME: "reference",
    OUTPUT_DIRECTORY: quote(output),
    INPUT: paths([...input.headers, ...(input.docFiles ?? [])]),
    STRIP_FROM_PATH: quote(resolve(input.root)),
    INCLUDE_PATH: paths(input.includes),
    // Clang defines the first one itself, and headers ask for it.
    PREDEFINED: ["__cplusplus=202302L", ...(input.defines ?? [])].map(quote).join(" "),
    EXAMPLE_PATH: paths(input.examples),
    GENERATE_XML: "YES",
    GENERATE_HTML: "NO",
    GENERATE_LATEX: "NO",
    XML_PROGRAMLISTING: "NO",
    HAVE_DOT: "NO",
    QUIET: "YES",
    // Show everything: hiding is for our own visibility rules, after the comparison.
    EXTRACT_PRIVATE: "YES",
    EXTRACT_PRIV_VIRTUAL: "YES",
    EXTRACT_STATIC: "YES",
    EXTRACT_LOCAL_CLASSES: "YES",
    EXTRACT_ANON_NSPACES: "YES",
    HIDE_UNDOC_MEMBERS: "NO",
    HIDE_UNDOC_CLASSES: "NO",
    HIDE_FRIEND_COMPOUNDS: "NO",
    INTERNAL_DOCS: "YES",
    // Without these, Doxygen reads names from the code as written, as we do.
    MACRO_EXPANSION: "NO",
    INHERIT_DOCS: "NO",
    // The first paragraph is the brief description (section 7.6), not the first sentence. See `convert.ts`.
    JAVADOC_AUTOBRIEF: "NO",
    // Turns words into links and changes their text: `#name` loses its `#`.
    AUTOLINK_SUPPORT: "NO",
    // Otherwise `///` and `/** */` disappear from examples.
    STRIP_CODE_COMMENTS: "NO",
    TAB_SIZE: String(TAB_SIZE),
  };
  return Object.entries(settings).map(([name, value]) => `${name} = ${value}\n`).join("");
}

export function runDoxygen(input: DoxygenInput): DoxygenOutput {
  const program = checkedProgram();
  // Doxygen only prints a warning for a missing file, and then its symbols would be missing.
  for (const path of [...input.headers, ...(input.docFiles ?? []), ...(input.includes ?? []), ...(input.examples ?? [])]) {
    if (!existsSync(resolve(input.root, path))) throw new Error(`${resolve(input.root, path)} does not exist`);
  }
  const folder = mkdtempSync(join(tmpdir(), "varde-doxygen-"));
  try {
    writeFileSync(join(folder, "Doxyfile"), doxyfile(input, folder));
    const { status, stderr, error } = spawnSync(program, ["Doxyfile"], {
      cwd: folder, encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
    });
    if (error) throw error;
    if (status !== 0) throw new Error(`Doxygen stopped with status ${status ?? "none"}:\n${stderr}`);
    const xml = join(folder, "xml");
    const files = readdirSync(xml).filter((name) => name.endsWith(".xml") && !["index.xml", "Doxyfile.xml"].includes(name));
    return { xml: Object.fromEntries(files.sort().map((name) => [name, readFileSync(join(xml, name), "utf8")])), warnings: stderr };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
