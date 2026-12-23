/** The width and height of a picture, in pixels, from the start of its file. Null for what isn't understood. */
export function imageSize(bytes: Uint8Array): [number, number] | null {
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let size: [number, number] | null;
  try {
    size = sizeOf(data);
  } catch (error) {
    // The file ends too early.
    if (error instanceof RangeError) return null;
    throw error;
  }
  return size && size[0] > 0 && size[1] > 0 ? size : null;
}

function sizeOf(data: Buffer): [number, number] | null {
  const word = (at: number, length = 4): string => data.toString("latin1", at, at + length);
  if (word(1, 3) === "PNG") return [data.readUInt32BE(16), data.readUInt32BE(20)];
  if (word(0) === "GIF8") return [data.readUInt16LE(6), data.readUInt16LE(8)];
  if (word(0, 2) === "\xff\xd8") return ofJpeg(data);
  if (word(0) === "RIFF" && word(8) === "WEBP") {
    if (word(12) === "VP8X") return [data.readUIntLE(24, 3) + 1, data.readUIntLE(27, 3) + 1];
    if (word(12) === "VP8 ") return [data.readUInt16LE(26) & 0x3fff, data.readUInt16LE(28) & 0x3fff];
    const bits = data.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
  }
  if (word(4) === "ftyp") {
    // AVIF: the box with the size is somewhere in the boxes before the picture.
    const at = data.indexOf("ispe", 8, "latin1");
    return at < 0 ? null : [data.readUInt32BE(at + 8), data.readUInt32BE(at + 12)];
  }
  return ofSvg(data.toString("utf8"));
}

function ofJpeg(data: Buffer): [number, number] | null {
  for (let at = 2; data.readUInt8(at) === 0xff; ) {
    const marker = data.readUInt8(at + 1);
    // The start of a frame, of any kind. 0xC4, 0xC8 and 0xCC are something else.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [data.readUInt16BE(at + 7), data.readUInt16BE(at + 5)];
    at += marker === 0xff ? 1 : 2 + data.readUInt16BE(at + 2);
  }
  return null;
}

/** Pixels in each unit of CSS. */
const UNITS: Record<string, number> = { "": 1, px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4 };

function ofSvg(text: string): [number, number] | null {
  const tag = /<svg\b((?:[^>"']|"[^"]*"|'[^']*')*)>/.exec(text)?.[1];
  if (tag === undefined) return null;
  const attribute = (name: string): string => new RegExp(`(?:^|\\s)${name}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1]?.trim() ?? "";
  const length = (name: string): number | null => {
    const [, number, unit = ""] = /^(\d*\.?\d+)([a-z]*)$/.exec(attribute(name)) ?? [];
    const pixels = UNITS[unit];
    return number === undefined || pixels === undefined ? null : Number(number) * pixels;
  };
  const [width, height] = [length("width"), length("height")];
  const [, , wide = 0, high = 0] = attribute("viewBox").split(/[\s,]+/).map(Number);
  const isKnown = wide > 0 && high > 0;
  if (width !== null && height !== null) return [Math.round(width), Math.round(height)];
  if (!isKnown) return null;
  if (width !== null) return [Math.round(width), Math.round((width * high) / wide)];
  if (height !== null) return [Math.round((height * wide) / high), Math.round(height)];
  return [Math.round(wide), Math.round(high)];
}
