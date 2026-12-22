/** Code that the preprocessor skips: which condition did it, and what can be done about it. */
import { expect, it } from "vitest";
import { modelOf } from "../support/build.ts";

const DECIDE = "Choose `compile.defines` so that the condition holds, or write an ordinary comment with //";
const FOREIGN = "Describe this elsewhere, or write an ordinary comment with //: the condition depends on the compiler, the platform or the standard";

it.each([
  ["#ifdef WITH_IT\n/// One.\nint a;\n#endif", "#ifdef WITH_IT", "Define WITH_IT in `compile.defines` to document this code"],
  ["#if defined(WITH_IT)\n/// One.\nint a;\n#endif", "#if defined(WITH_IT)", "Define WITH_IT in `compile.defines` to document this code"],
  ["#if WITH_IT // when asked\n/// One.\nint a;\n#endif", "#if WITH_IT", "Define WITH_IT in `compile.defines` to document this code"],
  ["#if WITH_IT > 2 && \\\n  defined B\n/// One.\nint a;\n#endif", "#if WITH_IT > 2 && defined B", DECIDE],
  ["#if 0\n/// One.\nint a;\n#endif", "#if 0", DECIDE],
  ["#define A\n#ifndef A\n/// One.\nint a;\n#endif", "#ifndef A", DECIDE],
  ["#ifdef _WIN32\n/// One.\nint a;\n#endif", "#ifdef _WIN32", FOREIGN],
  ["#if __cplusplus > 209900L\n/// One.\nint a;\n#endif", "#if __cplusplus > 209900L", FOREIGN],
  ["#ifdef WIN32\n/// One.\nint a;\n#endif", "#ifdef WIN32", FOREIGN],
  ["#ifdef __clang__\nint b;\n#if 0\n#endif\n#else\n/// One.\nint a;\n#endif", "the #else of #ifdef __clang__", FOREIGN],
  ["#ifdef WITH_IT\nint a; ///< One.\n#endif", "#ifdef WITH_IT", "Define WITH_IT in `compile.defines` to document this code"],
  ['#if 1\nconst char* s = R"(\n#endif\n)";\n#else\n/// One.\nint a;\n#endif', "#if", DECIDE],
  ["#if 1\n#elif defined(B)\n/// One.\nint a;\n#endif", "#elif defined(B)", DECIDE],
])("names the condition in %j", (code, condition, suggestion) => {
  const { problems } = modelOf(`${code}\nnamespace f { int x; }`);
  expect(problems).toMatchObject([{ rule: "skipped-code", message: expect.stringMatching(/^The preprocessor skips lines? .*, which contains? a documentation comment, because of /) as string, suggestion }]);
  expect(problems[0]?.message.split("because of ")[1]).toBe(condition);
});
