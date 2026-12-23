/** Pages from comments, sections, and what `@ref` finds. The fixture `pages` has the ordinary cases. */
import { describe, expect, it } from "vitest";
import { lines, modelOf, problems } from "../support/build.ts";

describe("pages from comments", () => {
  it("get different addresses, also when the ids are nearly the same", () => {
    const model = modelOf("namespace f { int a; }\n/// @page one_two\n\n/// @page One-Two\n\n/// @page index Start\n");
    expect(Object.keys(model.pages)).toEqual(["f", "pages/one_two", "pages/one-two"]);
    expect(model.mainPage).toEqual({ title: "Start", docs: null });
  });

  it("can be anywhere, also inside a group and before a declaration, which they are not about", () => {
    const model = modelOf(`/// @defgroup g G
/// @{
/** Text before the command.
 * @page p P */
namespace f {
int a;
}
/// @}
/// @ingroup nowhere
/// @page q Q`);
    expect(lines(model, /^(page|:|>|= namespace|from)/)).toEqual([
      "page namespace f \"f\"", "= namespace f @5-7 (group g)", "page topic topics/g \"G\"", "from group g", "> pages/p", "> f",
      "page text pages/p \"P\"", ": Text before the command.", "page text pages/q \"Q\"",
    ]);
    expect(problems(model)).toEqual(["unresolved-link a.hpp:9 There is no group nowhere"]);
  });

  it("list pages below them, but not themselves or what is no page", () => {
    const model = modelOf("namespace f { int a; }\n/// @page p P\n/// @subpage p, @subpage q, @subpage q again, @subpage f and @subpage none.\n\n/// @page q Q\n/// @subpage\n");
    expect(lines(model, /^>/)).toEqual(["> pages/q"]);
    expect(problems(model)).toEqual(["unresolved-link a.hpp:3 none matches nothing", "malformed-command a.hpp:6 @subpage needs the name of a page"]);
  });

  it("have links in titles of sections, to what has a title of its own", () => {
    const model = modelOf("namespace f { int a; }\n/// @page guide How to use it\n\n/// @page start Start\n/// @section first Read @ref guide\n/// Text.");
    expect(problems(model)).toEqual([]);
    expect(lines(model, /^#+ /)).toEqual(["# (anchor first)Read {How to use it -> pages/guide}"]);
  });

  it("keep only the first of several places with the same id", () => {
    const model = modelOf(`/// @file
/// @anchor start

/// @mainpage
/// @section start Start
namespace f {
/// Goes. @section use Use
void go();
/// Goes far. @section use Use it
void go(int);
/// See @ref use, @ref intro and @ref start.
int a;
}
/// @page p P
/// @section intro Intro and intro
/// @section intro Again

/// @page q Q
/// @section other Other`);
    expect(problems(model)).toEqual([[2, "start"], [9, "use"], [16, "intro"]].map(([line, id]) => `malformed-command a.hpp:${line} The name ${id} is already that of another place on the same page, so this one has none`).toSpliced(2, 0,
      ...["use", "intro"].map((id) => `unresolved-link a.hpp:11 ${id} means several things`)));
    expect(lines(model, /^(# |: See)/)).toEqual([
      ": See {use ?}, {intro ?} and {Start -> main#start}.", "# (anchor use)Use", "# Use it", "# (anchor intro)Intro and intro", "# (anchor again)Again",
      "# (anchor other)Other", "# (anchor start)Start",
    ]);
  });

  it("have links, also from what a comment copies", () => {
    const model = modelOf(`namespace f {
/// Go. @anchor here
/// @section more More
/// See @ref more.
void go();
/// @copydoc go
void stop();
}
/// @page p P
/// @copydoc f::go`);
    expect(lines(model, /See|^#+ /)).toEqual([
      "# (anchor more)More", "| See {More -> f/go#more}.", "# More", "| See {More -> f/go#more}.", "# (anchor more)More", "| See {More -> f/go#more}.",
    ]);
    expect(problems(model)).toEqual([]);
  });
});

describe("@ref", () => {
  it("means a page, section or anchor first, then a group and then a symbol, but in @see a symbol comes first", () => {
    const model = modelOf(`/// @defgroup one Group
/// @defgroup two Group
/// @page one Page
/// @section three Section
namespace f { struct one {}; void two(); void two(int); struct three {};
/// @ref one, @ref two, @ref three
/// @see one, three
/// @see two
int a;
}`);
    expect(lines(model, /\{one|\{Page|see: /)).toEqual([
      ": {Page -> pages/one}, {Group -> topics/two}, {Section -> pages/one#three}", "see: {one -> f/one}, {three -> f/three}", "see: {two -> f/two#two}",
    ]);
  });

  it("leads to another site for ids that the project does not have", () => {
    const externalRefs = { "step_(\\d+)(b)?": "https://example.org/\\1/\\2.html", "(std::.*)": "/std/\\1", "f::.*|here": "https://wrong.example" };
    const source = `/// @anchor here Here.
namespace f {
namespace detail { struct Hidden; }
/// @ref step_12, @ref step_1b "the step", [this](@ref step_3), @ref step_x, @ref std::a<b>, @ref here, @ref f::go and @ref f::detail::Hidden.
/// @see step_4
void go();
}`;
    // Also not for what stands in a hidden comment.
    const hidden = modelOf("/// @defgroup g G\n/// @{\n/// @}\nnamespace f {\nnamespace detail {\n/// @anchor step_1\n/// @internal\n/// @section step_2 Two\nint a;\n}\n/// See @ref step_1 and @ref step_2.\nint b;\n}", { comments: { externalRefs } });
    expect(lines(hidden, /See/)).toEqual([": See {step_1 ?} and {step_2 ?}."]);
    const model = modelOf(source, { comments: { externalRefs }, namespaces: ["::"] });
    expect(lines(model, /^(:|see:).*step/)).toEqual([
      ": [step_12](https://example.org/12/.html), [the step](https://example.org/1/b.html), [this](https://example.org/3/.html), {step_x ?}, " +
        "[std::a<b>](/std/std%3A%3Aa%3Cb%3E), {here -> f#here}, {f::go -> f/go#go} and {f::detail::Hidden ?}.",
      "see: [step_4](https://example.org/4/.html)",
    ]);
    expect(problems(model)).toEqual(["unresolved-link a.hpp:4 step_x matches nothing", "unresolved-link a.hpp:4 f::detail::Hidden is hidden, so nothing can link to it"]);
  });
});

it("a template with arguments in its own specialisation means the template", () => {
  const model = modelOf(`namespace f {
template <class T> struct Box {
  /// Goes.
  void go();
};
template <> struct Box<int> {
  /// @copydoc Box<T>::go()
  void go();
  /// See @ref Box<char>, @ref Box and @ref Box<int>.
  void stop();
};
}`);
  expect(problems(model)).toEqual([]);
  expect(lines(model, /^: /)).toEqual([": Goes.", ": Goes.", ": See {Box<char> -> f/Box}, {Box -> f/Box-int} and {Box<int> -> f/Box-int}."]);
  const global = modelOf("template <class T> struct Box {};\ntemplate <> struct Box<int> {\n  /// See @ref Box<char>.\n  void go();\n};", { namespaces: ["::"] });
  expect(lines(global, /See/)).toEqual([": See {Box<char> -> Box}."]);
});

describe("files with only documentation", () => {
  const read = (text: string) => modelOf({ "a.hpp": "namespace f { namespace g { int a; } namespace h { int b; } }", "b.dox": text }, { docs: ["*.dox"] });

  it("can write a namespace after a comment to say what it is about", () => {
    const model = read(`/// F.
namespace f {
  struct { } x;
  /// G.
  namespace g
  {}
}
/// H.
namespace f::h {}`);
    expect(lines(model, /^:/)).toEqual([": F.", ": G.", ": H."]);
    expect(problems(model)).toEqual([]);
  });

  it("can leave out what the option `namespaces` has", () => {
    const text = { "a.hpp": "namespace f { namespace g { int a; } namespace h { int b; } } namespace e { namespace h { int c; } }", "b.dox": "/// G.\nnamespace g {}\n/// H.\nnamespace h {}\n/// @namespace g\n/// More.\n" };
    const model = modelOf(text, { docs: ["*.dox"], namespaces: ["f", "e"] });
    expect(lines(model, /^[:|]/)).toEqual([": G.", "| More."]);
    // It could be either.
    expect(problems(model)).toEqual(["orphan-comment b.dox:3 There is no namespace h in the headers"]);
  });

  it("say so when there is no such namespace, or when it is not right after the comment", () => {
    expect(problems(read("/// F.\nnamespace nope {}\n/// G.\nint a; namespace f {}\n///< H.\nnamespace f {}\n/// End."))).toEqual([
      "orphan-comment b.dox:1 There is no namespace nope in the headers", "orphan-comment b.dox:3 No declaration that can be documented follows this comment",
      "orphan-comment b.dox:5 There is no declaration before this comment that it can document",
      "orphan-comment b.dox:7 No declaration that can be documented follows this comment",
    ]);
  });
});

describe("blocks", () => {
  it("may close where the same namespace is opened again", () => {
    const model = modelOf("/// @defgroup g G\n\nnamespace f {\n/// @ingroup g\n/// @{\n\nint a;\n}\nnamespace f {\nint b;\n/// @}\nint c;\n}");
    expect(problems(model)).toEqual([]);
    expect(lines(model, /^= variable/)).toEqual(["= variable f::c @12", "= variable f::a @7 (group g)", "= variable f::b @10 (group g)"]);
  });

  it("without braces end with their namespace, also when it is opened again", () => {
    const model = modelOf("namespace f {\n/// @name One\n\nvoid a();\n}\nnamespace f {\n/// B.\nvoid b();\n}\nnamespace g {\n/// @name Two\n\nvoid c();\n}\nnamespace g { void d(); }", { namespaces: ["f", "g"] });
    expect(lines(model, /^= function/)).toEqual(["= function f::a() @4 (name One)", "= function f::b() @8", "= function g::c() @13 (name Two)", "= function g::d() @15"].sort());
  });

  it("have the text after @{ at the start of a file", () => {
    const model = modelOf("/** @defgroup g G\n * @{\n * Text of the group. */\n\n/** @defgroup h H */\n/** @} */\nnamespace f { int a; }");
    expect(lines(model, /^(:|file)/)).toEqual([": Text of the group."]);
    expect(problems(model)).toEqual([]);
  });

  it("have the text after @{ when no declaration follows, as in Doxygen", () => {
    const model = modelOf("/** @defgroup g G\n * First.\n * @{\n * Second. */\n/** @} */\n/** @{\n * Third. */\n");
    expect(lines(model, /^[:|]/)).toEqual([": First.", "| Second."]);
    expect(problems(model).slice(1)).toEqual([
      "group-unbalanced a.hpp:6 @{ without @}", "family-first-member a.hpp:7 Doxygen adds this comment to the group, because no blank line separates it from @{",
      "orphan-comment a.hpp:7 No declaration that can be documented follows this comment",
    ]);
  });
});

it("advises to exclude a header that undefines macros for the others", () => {
  const files = { "a.hpp": "#define F_INT int\n#define F_OWN int\n", "b.hpp": "#undef F_INT\n#define F_OWN int\n#undef F_OWN\n", "c.hpp": "namespace f { F_INT a; F_OWN b; }" };
  const advice = modelOf(files).problems.filter(({ rule }) => rule === "clang-error").map(({ message, suggestion }) => `${message}: ${suggestion}`);
  expect(advice).toEqual([
    "unknown type name 'F_INT': b.hpp undefines the macro F_INT for all headers that are read after it. Add it to `exclude` if it is meant for that",
    expect.stringContaining("unknown type name 'F_OWN': Correct the code"),
  ]);
  expect(problems(modelOf({ ...files, "b.hpp": "#undef F_INT\n" }, { exclude: ["b.*"] }))).toEqual([]);
});
