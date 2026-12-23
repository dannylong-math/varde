/** Comments on the line of a preprocessor directive. They are part of it, and never about the declaration after it. */
import { describe, expect, it } from "vitest";
import { modelOf, problems } from "../support/build.ts";

/** Name and text of everything with documentation, and the problems. */
const read = (source: string): [string[], string[]] => {
  const model = modelOf(source, { namespaces: ["::"] });
  const texts = Object.values(model.symbols).flatMap(({ name, docs }) => (docs ? [`${name}: ${JSON.stringify(docs.brief)}`] : []));
  return [texts.map((text) => text.replace(/\[\{"type":"text","text":"(.*?)"\}\]/, "$1")), [...problems(model), ...Object.values(model.files).filter(({ docs }) => docs).map(({ path }) => `docs of ${path}`)]];
};

describe("a comment on the line of a #define is about the macro", () => {
  it.each([
    ["#define LIMIT 8 /** Most items. */\nstruct Plain {};", "LIMIT"],
    ["#define LIMIT 8 /// Most items.\nstruct Plain {};", "LIMIT"],
    ["#define LIMIT /** Most items. */ 8\nstruct Plain {};", "LIMIT"],
    ["#define LIMIT(x) \\\n  x /** Most items. */ \\\n  + 1\nstruct Plain {};", "LIMIT"],
    ["#define LIMIT 8 ///< Most items.\nstruct Plain {};", "LIMIT"],
    ["#define LIMIT /** Most items. */\nstruct Plain {};", "LIMIT"],
    ["#pragma once\n#define LIMIT 8 /** Most\n items. */\nstruct Plain {};", "LIMIT"],
    ["/** Most items. */ struct Plain {};", "Plain"],
    ["/** Most items. */ \n#define LIMIT 8", "LIMIT"],
    ["/** Most items. */ #define LIMIT 8\nstruct Plain {};", "LIMIT"],
  ])("%j", (source, name) => {
    const [texts, wrong] = read(`struct First {};\n${source}`);
    expect(texts.map((text) => text.replace("\\n", " "))).toEqual([`${name}: Most items.`]);
    expect(wrong).toEqual([]);
  });
});

it.each(["#include <stddef.h> /** Why. */", "#include <stddef.h> ///< Why.", "#if 1 /** Why. */\n#endif", "#undef A /// Why."])("reports a comment on the line of %j", (directive) => {
  const orphan = "This comment is on the line of a preprocessor directive, which can't be documented";
  expect(read(`struct First {};\n${directive}\nstruct Plain {};`)).toEqual([[], [`orphan-comment a.hpp:2 ${orphan}`]]);
  // Also at the start of the file.
  expect(read(`${directive}\n#include <stddef.h>\nstruct Plain {};`)).toEqual([[], [`orphan-comment a.hpp:1 ${orphan}`]]);
});
