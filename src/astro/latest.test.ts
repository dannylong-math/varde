import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Latest } from "./latest.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** A reading that ends when the test says so. */
function controlled() {
  const pending: { resolve: (value: string) => void; reject: (error: Error) => void }[] = [];
  const read = vi.fn(() => new Promise<string>((resolve, reject) => void pending.push({ resolve, reject })));
  return { read, pending, latest: new Latest(read, 60, 1000) };
}

it("reads at once when nothing has changed, and once for everyone who asks", async () => {
  const { read, pending, latest } = controlled();
  const both = [latest.latest(), latest.latest()];
  expect(read).toHaveBeenCalledTimes(1);
  pending[0]?.resolve("a");
  expect(await Promise.all(both)).toEqual(["a", "a"]);
  void latest.latest();
  expect(read).toHaveBeenCalledTimes(2);
});

it("waits until a file has been saved completely", async () => {
  const { read, latest } = controlled();
  latest.changed();
  void latest.latest();
  await vi.advanceTimersByTimeAsync(50);
  latest.changed();
  await vi.advanceTimersByTimeAsync(50);
  // The wait has started again.
  expect(read).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(20);
  expect(read).toHaveBeenCalledTimes(1);
});

it("never gives out what was read before the last change, and never reads twice at once", async () => {
  const { read, pending, latest } = controlled();
  const answer = latest.latest();
  const done = vi.fn();
  void answer.then(done);
  latest.changed();
  latest.changed();
  await vi.advanceTimersByTimeAsync(900);
  expect(read).toHaveBeenCalledTimes(1);
  pending[0]?.resolve("old");
  await vi.advanceTimersByTimeAsync(59);
  expect([done.mock.calls.length, read.mock.calls.length]).toEqual([0, 1]);
  await vi.advanceTimersByTimeAsync(1);
  expect(read).toHaveBeenCalledTimes(2);
  pending[1]?.resolve("new");
  expect(await answer).toBe("new");
});

it("forgets an error too when the files have changed in the meantime", async () => {
  const { pending, latest } = controlled();
  const answer = latest.latest();
  latest.changed();
  pending[0]?.reject(new Error("half a file"));
  await vi.advanceTimersByTimeAsync(60);
  pending[1]?.resolve("whole");
  expect(await answer).toBe("whole");
  const failing = latest.latest();
  pending[2]?.reject(new Error("broken"));
  await expect(failing).rejects.toThrow("broken");
  void latest.latest();
  expect(pending).toHaveLength(4);
});

it("keeps nobody waiting for longer than the limit, and says that there is more", async () => {
  const { read, pending, latest } = controlled();
  latest.changed();
  void latest.latest();
  // Changes that leave no pause.
  for (let i = 0; i < 25; i++) {
    await vi.advanceTimersByTimeAsync(50);
    if (read.mock.calls.length > 0) break;
    latest.changed();
  }
  expect(read).toHaveBeenCalledTimes(1);
  expect(performance.now()).toBeGreaterThan(1000);
  latest.changed();
  const answer = latest.latest();
  pending[0]?.resolve("a");
  expect(await answer).toBe("a");
  expect(latest.isOutdated()).toBe(true);
  // The next one may take as long again.
  const next = latest.latest();
  await vi.advanceTimersByTimeAsync(60);
  latest.changed();
  pending[1]?.resolve("b");
  await vi.advanceTimersByTimeAsync(60);
  pending[2]?.resolve("c");
  expect(await next).toBe("c");
  expect(latest.isOutdated()).toBe(false);
});
