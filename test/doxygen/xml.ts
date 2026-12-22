/** Doxygen's XML as a simple tree, in document order. */
import { XMLParser } from "fast-xml-parser";

export interface XmlElement {
  tag: string;
  attributes: Record<string, string>;
  children: XmlNode[];
}
export type XmlNode = string | XmlElement;

const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: "",
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
  // Decoded below instead: the parser has a limit on the number of entities.
  processEntities: false,
});

const NAMED: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

function decode(text: string): string {
  return text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (entity, hex?: string, decimal?: string, name?: string) => {
    if (hex) return String.fromCodePoint(parseInt(hex, 16));
    if (decimal) return String.fromCodePoint(Number(decimal));
    const char = NAMED[name ?? ""];
    if (char === undefined) throw new Error(`Unknown XML entity ${entity}`);
    return char;
  });
}

function toNode(raw: Record<string, unknown>): XmlNode {
  const { ":@": attributes = {}, ...rest } = raw;
  const [entry] = Object.entries(rest);
  if (!entry) throw new Error("The XML parser returned an empty node");
  const [tag, value] = entry;
  if (tag === "#text") return decode(String(value));
  return {
    tag,
    attributes: Object.fromEntries(
      Object.entries(attributes as Record<string, string>).map(([name, text]) => [name, decode(text)]),
    ),
    children: (value as Record<string, unknown>[]).map(toNode),
  };
}

/** The root element of a file. */
export function parseXml(xml: string): XmlElement {
  const nodes = (parser.parse(xml) as Record<string, unknown>[]).map(toNode);
  const root = nodes.find((node) => typeof node !== "string" && !node.tag.startsWith("?"));
  if (root === undefined || typeof root === "string") throw new Error("The XML has no root element");
  return root;
}

export function elements(parent: XmlElement | undefined, ...tags: string[]): XmlElement[] {
  return (parent?.children ?? []).filter((node) => typeof node !== "string" && tags.includes(node.tag)) as XmlElement[];
}

export function element(parent: XmlElement | undefined, tag: string): XmlElement | undefined {
  return elements(parent, tag)[0];
}

/** All text inside, without the elements around it. */
export function textOf(node: XmlNode | undefined): string {
  if (node === undefined) return "";
  return typeof node === "string" ? node : node.children.map(textOf).join("");
}
