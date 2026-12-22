import { describe, expect, it } from "vitest";
import { NameAllocator, shortHash, slugOfName, slugOfTitle } from "./names.ts";

describe("slugOfName", () => {
  it.each([
    ["Box", "", "Box"], ["calc_dT", "", "calc_dT"], ["Größe", "", "Größe"], ["~Box", "", "Box-destructor"],
    ["Box", "<T*>", "Box-T-ptr"], ["Box", "<const T&, T&&>", "Box-const-T-ref-T-rref"], ["Box", "<-1>", "Box-minus-1"], ["Box", "<>", "Box-x"],
    ["operator<=>", "", "operator-spaceship"], ["operator []", "", "operator-index"], ["operator new[]", "", "operator-new"],
    ["operator std::string", "", "operator-std-string"], ['operator""_km', "", "operator-literal-_km"], ["operator_like", "", "operator_like"],
  ])("writes %s%s as %s", (name, args, slug) => {
    expect(slugOfName(name, args)).toBe(slug);
  });
});

it("writes titles in lower case, and has something for those without words", () => {
  expect(slugOfTitle("Pressure & its `dT`")).toBe("pressure-its-dt");
  expect(slugOfTitle("***")).toBe("untitled");
});

it("hashes as FNV-1a does", () => {
  // The published values for these texts.
  expect([shortHash(""), shortHash("a"), shortHash("foobar")]).toEqual(["811c9dc5", "e40c292c", "bf9cf968"]);
});

describe("NameAllocator", () => {
  it("adds a kind, then a hash, then a number", () => {
    const names = new NameAllocator();
    const hash = shortHash("same");
    expect(Array.from({ length: 5 }, () => names.allocate("Box", "class", "same"))).toEqual([
      "Box", "Box-class", `Box-class-${hash}`, `Box-class-${hash}-2`, `Box-class-${hash}-3`,
    ]);
  });

  it("takes upper and lower case as the same, unless told otherwise", () => {
    const names = new NameAllocator();
    names.reserve("BOX");
    expect(names.allocate("box", "class", "")).toBe("box-class");
    const anchors = new NameAllocator({ ignoreCase: false });
    anchors.reserve("BOX");
    expect(anchors.allocate("box", "class", "")).toBe("box");
  });
});
