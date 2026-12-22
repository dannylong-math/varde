import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { toComparable } from "./comparable.ts";
import { compare, unexplained } from "./compare.ts";
import { convert } from "./convert.ts";
import { brief, group, model, param, section, smallModel, symbol } from "./hand-written.ts";
import { runDoxygen } from "./run.ts";

const root = fileURLToPath(new URL("fixtures", import.meta.url));

it("agrees with a model written by hand", () => {
  const reference = convert(runDoxygen({ root, headers: ["small.hpp"] }).xml);
  expect(compare(toComparable(smallModel()), reference)).toEqual([
    // Doxygen's fault: without a blank line after `@{`, the first comment becomes part of the block (section 4.4).
    { subject: "lib::Box<int>::get(int, const char*) const &", aspect: "docs", varde: "documented\nbrief: Reads the value.", doxygen: null },
    { subject: "@name Access in lib::Box<int>", aspect: "docs", varde: null, doxygen: "documented\nbrief: Reads the value." },
  ]);
});

it("shows that Doxygen puts a whole @name block into the group of one member", () => {
  const overload = (id: string, type: string, parts: object): ReturnType<typeof symbol> => symbol({
    id, kind: "function", name: "pressure", qualifiedName: "lib::pressure", parent: "ns", section: "s",
    params: [param("x", type)], ...parts,
  });
  const ours = toComparable(model(
    [
      symbol({ id: "ns", kind: "namespace", name: "lib" }),
      overload("tagged", "double", { groups: ["inner"], docs: brief("Pressure.") }),
      overload("untagged", "const double *", {}),
    ],
    [group({ id: "inner", title: "Inner group", parents: ["outer"] })],
    [section({ id: "s", title: "Pressure", docs: brief("Pressure and its derivatives.") })],
  ));
  const isPart = ({ subject }: { subject: string }): boolean => /pressure|Pressure/.test(subject);
  const differences = compare(ours, convert(runDoxygen({ root, headers: ["groups.hpp"] }).xml)).filter(isPart);
  const difference = { subject: "lib::pressure(const double*)", aspect: "groups", varde: "", doxygen: "inner" };
  expect(differences).toEqual([difference]);
  expect(unexplained(differences, [{ ...difference, reason: "Only the member with @ingroup is in the group" }])).toEqual([]);
});
