// Fetches the pinned commit of Fugacity into `.cache/fugacity`. Does nothing if it is already there.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const REPOSITORY = "https://github.com/dannylong-math/fugacity.git";
export const COMMIT = "5d25e4d0775997d841f0c6d07300703ef94ca2f3";
export const FUGACITY = fileURLToPath(new URL("../.cache/fugacity", import.meta.url));

// In a git hook, these say which repository to work on, and they win over `-C`.
const { GIT_DIR, GIT_WORK_TREE, GIT_INDEX_FILE, ...env } = process.env;

/**
 * Runs git in the copy of Fugacity.
 * @param {string[]} args
 */
export const git = (...args) => execFileSync("git", ["-C", FUGACITY, ...args], { encoding: "utf8", env }).trim();

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(FUGACITY, { recursive: true });
  // Without this check, git would work on the repository around `.cache`.
  if (!existsSync(`${FUGACITY}/.git`)) git("init", "--quiet");
  let current = null;
  try {
    current = git("rev-parse", "--verify", "--quiet", "HEAD");
  } catch {
    // A new repository has no HEAD yet.
  }
  if (current !== COMMIT) git("fetch", "--quiet", "--depth", "1", REPOSITORY, COMMIT);
  // Also undoes changes that were made by hand.
  git("checkout", "--quiet", "--force", "--detach", COMMIT);
  git("clean", "--quiet", "--force", "-dx");
  console.log(`Fugacity ${COMMIT.slice(0, 7)} is in ${FUGACITY}`);
}
