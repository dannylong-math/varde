/** Reads something again when it has changed: one reading at a time, and only of what is still there at its end. */
export class Latest<T> {
  readonly #read: () => Promise<T>;
  readonly #delay: number;
  /** Counts the changes, and which of them have been waited for. */
  #changes = 0;
  #settled = 0;
  #work: Promise<T> | null = null;

  /** @param delay Milliseconds without another change before the reading starts. */
  constructor(read: () => Promise<T>, delay: number) {
    this.#read = read;
    this.#delay = delay;
  }

  /** What has been read so far is out of date, and so is what is being read now. */
  changed(): void {
    this.#changes++;
  }

  /** Everyone who asks while it is being read gets the same answer, or the same error. */
  latest(): Promise<T> {
    this.#work ??= this.#run().finally(() => (this.#work = null));
    return this.#work;
  }

  async #run(): Promise<T> {
    for (;;) {
      // Editors write a file in several steps, and tools write several files.
      while (this.#settled !== this.#changes) {
        this.#settled = this.#changes;
        await new Promise((resolve) => setTimeout(resolve, this.#delay));
      }
      const [outcome] = await Promise.allSettled([this.#read()]);
      // An error too can come from a file that was half written.
      if (this.#settled !== this.#changes) continue;
      if (outcome.status === "rejected") throw outcome.reason;
      return outcome.value;
    }
  }
}
