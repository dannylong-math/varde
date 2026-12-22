/** The text of a file, and conversion of Clang's UTF-8 offsets to places in it. */
import type { SourceRange } from "../core/raw.ts";

export class Source {
  /** Relative to the project root, with forward slashes. */
  readonly path: string;
  readonly text: string;
  /** UTF-16 index of each UTF-8 byte; null when every character is one byte. */
  readonly #indexes: Uint32Array | null;
  /** Where each line starts. */
  readonly #lines: number[] = [0];

  constructor(path: string, text: string) {
    this.path = path;
    this.text = text;
    this.#indexes = Buffer.byteLength(text) === text.length ? null : indexBytes(text);
    for (const { index, 0: end } of text.matchAll(/\r\n|\n|\r/g)) this.#lines.push(index + end.length);
  }

  /** The UTF-16 index for a UTF-8 offset. */
  index(byte: number): number {
    return this.#indexes ? (this.#indexes[byte] as number) : byte;
  }

  /** The line of an index, counted from 1. */
  line(index: number): number {
    let low = 0;
    let high = this.#lines.length;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if ((this.#lines[middle] as number) <= index) low = middle;
      else high = middle;
    }
    return low + 1;
  }

  /** From `start` up to, but not including, `end`. */
  range(start: number, end: number): SourceRange {
    const line = this.line(start);
    return {
      file: this.path,
      start,
      end,
      line,
      column: start - (this.#lines[line - 1] as number) + 1,
      endLine: this.line(Math.max(start, end - 1)),
    };
  }
}

function indexBytes(text: string): Uint32Array {
  const indexes = new Uint32Array(Buffer.byteLength(text) + 1);
  let byte = 0;
  let index = 0;
  for (const character of text) {
    const length = Buffer.byteLength(character);
    indexes.fill(index, byte, byte + length);
    byte += length;
    index += character.length;
  }
  indexes[byte] = index;
  return indexes;
}
