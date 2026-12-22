/** Builds small sites with Astro, or starts its development server, in a temporary folder, from the source of varde and not from `dist`. */
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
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

export interface DevServer {
  /** Without a slash at the end. */
  url: string;
  pid: number;
  /** What it has printed so far, without colours. */
  output: () => string;
  stop: () => Promise<void>;
}

export interface Project {
  folder: string;
  write: (files: Record<string, string>) => void;
  build: (env?: Record<string, string>) => Built;
  /** Returns when it answers. */
  dev: () => Promise<DevServer>;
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

/** Playwright runs several tests at once, so each server gets a port that nothing uses. */
async function freePort(): Promise<number> {
  const server = createServer().listen(0);
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  return port;
}

/** @param config The argument of `defineConfig`, in which `varde`, `cppDocs`, `cppLinks`, `satteri` and `starlight` can be used. @param imports More lines for the top of that file. */
export function createProject(config: string, files: Record<string, string>, imports = ""): Project {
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
${imports}
const site = ${config};
// Its default is inside node_modules, which all projects share.
export default { site: "https://varde.example", cacheDir: "./.cache", ...site };
`,
    "src/content.config.ts": CONTENT,
    ...files,
  });
  // Vitest sets those of `import.meta.env`, and Astro would take them for its own: then drafts are pages, for example.
  const { CI: _ci, VITEST: _vitest, NODE_ENV: _env, BASE_URL: _base, MODE: _mode, DEV: _dev, PROD: _prod, SSR: _ssr, ...outer } = process.env;
  const environment = { ...outer, NO_COLOR: "1", FORCE_COLOR: "0", ASTRO_TELEMETRY_DISABLED: "1" };
  const astro = join(root, "node_modules/astro/bin/astro.mjs");
  // eslint-disable-next-line no-control-regex
  const plain = (text: string): string => text.replace(/\u001b\[\d+m/g, "");
  return {
    folder,
    write,
    async dev() {
      const port = await freePort();
      // `--ignore-lock` also keeps it in the foreground when an AI agent runs the tests: see playwright.config.ts.
      const server = spawn("node", [astro, "dev", "--port", String(port), "--ignore-lock"], { cwd: folder, env: environment, stdio: ["ignore", "pipe", "pipe"] });
      let output = "";
      server.stdout.on("data", (data: Buffer) => (output += data.toString()));
      server.stderr.on("data", (data: Buffer) => (output += data.toString()));
      const exit = once(server, "exit");
      const url = `http://localhost:${port}`;
      while (!(await fetch(url).then(() => true, () => false))) {
        if (server.exitCode !== null) throw new Error(`The development server has stopped:\n${plain(output)}`);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      return {
        url,
        pid: server.pid as number,
        output: () => plain(output),
        async stop() {
          server.kill();
          await exit;
        },
      };
    },
    build(env = {}) {
      const { status, stdout, stderr } = spawnSync("node", [astro, "build"], { cwd: folder, encoding: "utf8", env: { ...environment, ...env } });
      return {
        status, output: plain(stdout + stderr),
        read: (path) => (existsSync(join(folder, "dist", path)) ? readFileSync(join(folder, "dist", path), "utf8") : null),
      };
    },
    delete: () => rmSync(folder, { recursive: true }),
  };
}
