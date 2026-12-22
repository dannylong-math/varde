/** Builds small sites with Astro in a temporary folder, from the source of varde and not from `dist`. */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));

// Only Astro itself depends on this package.
const satteri = createRequire(createRequire(import.meta.url).resolve("astro/package.json")).resolve("@astrojs/markdown-satteri");

export interface Built {
  status: number | null;
  /** What Astro has printed, without colours. */
  output: string;
  /** Content of a file of the built site, or null. */
  read: (path: string) => string | null;
}

export interface Project {
  write: (files: Record<string, string>) => void;
  build: (env?: Record<string, string>) => Built;
  delete: () => void;
}

const CONTENT = `
import { defineCollection } from "astro:content";
import { docsLoader } from "@astrojs/starlight/loaders";
import { docsSchema } from "@astrojs/starlight/schema";
import { cppLoader } from ${JSON.stringify(join(root, "src/astro/collection.ts"))};
export const collections = {
  docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
  cpp: defineCollection({ loader: cppLoader() }),
};
`;

/** @param config The argument of `defineConfig`, in which `varde`, `cppDocs`, `cppLinks`, `satteri` and `starlight` can be used. */
export function createProject(config: string, files: Record<string, string>): Project {
  // Inside the repository, for its `node_modules`.
  const parent = join(root, "test/site/tmp");
  mkdirSync(parent, { recursive: true });
  const folder = mkdtempSync(join(parent, "site-"));
  const write = (list: Record<string, string>): void => {
    for (const [path, text] of Object.entries(list)) {
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), text);
    }
  };
  write({
    // Astro looks here for packages with source code to compile.
    "package.json": '{ "type": "module", "dependencies": { "@astrojs/starlight": "*" } }',
    "astro.config.mjs": `
import starlight from "@astrojs/starlight";
import { varde } from ${JSON.stringify(join(root, "src/astro/index.ts"))};
import { cppDocs, cppLinks } from ${JSON.stringify(join(root, "src/starlight/index.ts"))};
import { satteri } from ${JSON.stringify(satteri)};
const site = ${config};
// Its default is inside node_modules, which all projects share.
export default { site: "https://varde.example", cacheDir: "./.cache", ...site };
`,
    "src/content.config.ts": CONTENT,
    ...files,
  });
  return {
    write,
    build(env = {}) {
      // Vitest sets those of `import.meta.env`, and Astro would take them for its own: then drafts are pages, for example.
      const { CI: _ci, VITEST: _vitest, NODE_ENV: _env, BASE_URL: _base, MODE: _mode, DEV: _dev, PROD: _prod, SSR: _ssr, ...outer } = process.env;
      const { status, stdout, stderr } = spawnSync("node", [join(root, "node_modules/astro/bin/astro.mjs"), "build"], {
        cwd: folder, encoding: "utf8", env: { ...outer, NO_COLOR: "1", FORCE_COLOR: "0", ASTRO_TELEMETRY_DISABLED: "1", ...env },
      });
      return {
        // eslint-disable-next-line no-control-regex
        status, output: (stdout + stderr).replace(/\u001b\[\d+m/g, ""),
        read: (path) => (existsSync(join(folder, "dist", path)) ? readFileSync(join(folder, "dist", path), "utf8") : null),
      };
    },
    delete: () => rmSync(folder, { recursive: true }),
  };
}
