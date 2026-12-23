import { expect, it } from "vitest";
import { imageSize } from "./image-size.ts";

const bytes = (...parts: (string | number[])[]): Uint8Array => Uint8Array.from(parts.flatMap((part) => (typeof part === "string" ? [...Buffer.from(part, "latin1")] : part)));
const zeros = (count: number): number[] => Array.from({ length: count }, () => 0);
const png = bytes("\x89PNG\r\n\x1a\n", [0, 0, 0, 13], "IHDR", [0, 0, 1, 2, 0, 0, 0, 5]);

it.each<[string, Uint8Array, [number, number] | null]>([
  ["PNG", png, [258, 5]],
  ["GIF", bytes("GIF89a", [2, 1, 5, 0]), [258, 5]],
  // A comment, a table for Huffman codes, a filling byte, and the frame.
  ["JPEG", bytes([0xff, 0xd8, 0xff, 0xfe, 0, 4, 1, 1, 0xff, 0xc4, 0, 2, 0xff, 0xff, 0xc2, 0, 11, 8, 0, 5, 1, 2]), [258, 5]],
  ["JPEG without a frame", bytes([0xff, 0xd8, 0, 0]), null],
  ["WebP with loss", bytes("RIFF", zeros(4), "WEBPVP8 ", zeros(10), [2, 1, 5, 0]), [258, 5]],
  ["WebP without loss", bytes("RIFF", zeros(4), "WEBPVP8L", zeros(4), [0x2f, 1, 0, 1, 0]), [2, 5]],
  ["WebP with more", bytes("RIFF", zeros(4), "WEBPVP8X", zeros(8), [1, 1, 0, 4, 0, 0]), [258, 5]],
  ["AVIF", bytes(zeros(4), "ftypavif", zeros(4), "ispe", zeros(4), [0, 0, 1, 2, 0, 0, 0, 5]), [258, 5]],
  ["AVIF without a size", bytes(zeros(4), "ftypavif", zeros(20)), null],
  ["a file that ends too early", bytes("GIF89a"), null],
  ["a picture without a size", bytes("GIF89a", zeros(4)), null],
  ["something else", bytes("Hello"), null],
])("reads the size of %s", (_, data, size) => {
  expect(imageSize(data)).toEqual(size);
});

it.each<[string, [number, number] | null]>([
  ['<?xml version="1.0"?><svg xmlns="a>b" width="30" height="20.4px">', [30, 20]],
  ["<svg width='1in' height='72pt'>", [96, 96]],
  ['<svg viewBox="0 0 40,20">', [40, 20]],
  ['<svg width="100%" viewBox="0 0 40 20">', [40, 20]],
  ['<svg width="80" viewBox="0 0 40 20">', [80, 40]],
  ['<svg height="80" viewBox="0 0 40 20">', [160, 80]],
  ['<svg width="3em">', null],
  ['<svg stroke-width="3" width="5" height="6">', [5, 6]],
])("reads %s", (text, size) => {
  expect(imageSize(Buffer.from(text))).toEqual(size);
});

it("reads what is in a part of a buffer", () => {
  expect(imageSize(Buffer.concat([Buffer.from("xyz"), png]).subarray(3))).toEqual([258, 5]);
});
