/**
 * Reads something again when it has changed: one reading at a time, and what has changed meanwhile is read again before
 * anyone gets it. Only when the changes don't stop, the last reading is given out as it is: see `isOutdated`.
 */
export class Latest<T> {
  readonly #read: () => Promise<T>;
  readonly #delay: number;
  readonly #limit: number;
  /** Counts the changes, and which of them have been waited for. */
  #changes = 0;
  #settled = 0;
  /** When the first of the changes came that nobody has seen the result of. */
  #since: number | null = null;
  #work: Promise<T> | null = null;

  /**
   * @param delay Milliseconds without another change before the reading starts.
   * @param limit Milliseconds after which nobody is kept waiting any longer by more changes.
   */
  constructor(read: () => Promise<T>, delay: number, limit: number) {
    this.#read = read;
    this.#delay = delay;
    this.#limit = limit;
  }

  /** What has been read so far is out of date, and so is what is being read now. */
  changed(): void {
    this.#changes++;
    this.#since ??= performance.now();
  }

  /** Whether there were changes during the last reading, so that it has to be asked for again. */
  isOutdated(): boolean {
    return this.#settled !== this.#changes;
  }

  /** Everyone who asks while it is being read gets the same answer, or the same error. */
  latest(): Promise<T> {
    this.#work ??= this.#run().finally(() => (this.#work = null));
    return this.#work;
  }

  async #run(): Promise<T> {
    for (;;) {
      // Editors write a file in several steps, and tools write several files.
      while (this.isOutdated()) {
        this.#settled = this.#changes;
        await new Promise((resolve) => setTimeout(resolve, this.#delay));
        if (this.#isLate()) this.#settled = this.#changes;
      }
      const [outcome] = await Promise.allSettled([this.#read()]);
      // An error too can come from a file that was half written.
      if (this.isOutdated() && !this.#isLate()) continue;
      this.#since = this.isOutdated() ? performance.now() : null;
      if (outcome.status === "rejected") throw outcome.reason;
      return outcome.value;
    }
  }

  #isLate(): boolean {
    return this.#since !== null && performance.now() - this.#since > this.#limit;
  }
}
