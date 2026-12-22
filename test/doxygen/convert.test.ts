import { expect, it } from "vitest";
import { convert } from "./convert.ts";

const compound = (kind: string, content: string): Record<string, string> => ({
  "a.xml": `<doxygen><compounddef id="a" kind="${kind}"><compoundname>a</compoundname>${content}</compounddef></doxygen>`,
});

// Leaving something out silently would look like agreement, or like a fault of our own.
it.each([
  ["a kind of compound", compound("module", ""), "compound kind module (a) is not handled"],
  ["a kind of member", compound("class", '<sectiondef><memberdef kind="signal"><name>s</name></memberdef></sectiondef>'),
    "member kind signal (s) is not handled"],
  ["an element", compound("class", "<detaileddescription><para><dot>x</dot></para></detaileddescription>"),
    "<dot> in Doxygen's documentation is not handled"],
  ["a kind of list", compound("class", '<detaileddescription><para><parameterlist kind="new"/></para></detaileddescription>'),
    "Unknown kind of <parameterlist> in Doxygen's XML: new"],
  ["a kind of formula", compound("class", "<detaileddescription><para><formula>x</formula></para></detaileddescription>"),
    "Unknown kind of formula in Doxygen's XML: x"],
])("stops at %s that it does not know", (_, xml, message) => {
  expect(() => convert(xml)).toThrow(message);
});
