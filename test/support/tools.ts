/** Where the tests find the programs and code that `bun install` does not bring. */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { FUGACITY } from "../../scripts/fetch-fugacity.js";

/** Doxygen 1.18.0, installed as in SPEC.md section 12.2. `VARDE_DOXYGEN` overrides the path. */
export function doxygen(): string {
  const path = process.env["VARDE_DOXYGEN"] ?? join(homedir(), ".local/opt/doxygen-1.18.0/bin/doxygen");
  if (!existsSync(path)) throw new Error(`${path} does not exist. Install Doxygen as in SPEC.md section 12.2`);
  return path;
}

/** The folder with the pinned commit of Fugacity. */
export function fugacity(): string {
  if (!existsSync(join(FUGACITY, "include"))) throw new Error("Run `bun run fugacity` first");
  return FUGACITY;
}
