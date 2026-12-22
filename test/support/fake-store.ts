/** The part of Astro's content store that the loader uses, for tests. Like the real one, it keeps an entry with the same digest. */
import { vi } from "vitest";
import type { LoadContext, Log } from "../../src/astro/run.ts";

type Entry = Parameters<LoadContext["store"]["set"]>[0];

export function fakeLog(): Log & { lines: string[] } {
  const lines: string[] = [];
  const write = (level: string) => (message: string) => void lines.push(`${level} ${message}`);
  return { lines, info: write("info"), warn: write("warn"), error: write("error") };
}

export function fakeContext(): LoadContext & { store: { clear: () => void }; entries: Map<string, Entry>; logger: ReturnType<typeof fakeLog>; set: ReturnType<typeof vi.fn> } {
  const entries = new Map<string, Entry>();
  const set = vi.fn((entry: Entry) => {
    if (entry.digest !== undefined && entries.get(entry.id)?.digest === entry.digest) return false;
    entries.set(entry.id, entry);
    return true;
  });
  return { entries, set, store: { has: (key) => entries.has(key), set, clear: () => entries.clear() }, logger: fakeLog(), generateDigest: (data) => `${data.length}:${data.slice(-40)}` };
}

