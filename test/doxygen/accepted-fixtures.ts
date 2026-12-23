/**
 * Where our models of `test/fixtures` differ from Doxygen's on purpose, by cause. Each entry is one difference, and
 * has been checked against the header: `[subject, aspect, ours, Doxygen's]`. `docs/review/checkpoint-2.md` lists the
 * reasons.
 */
import type { AcceptedDifference } from "./compare.ts";

type Entry = [subject: string, aspect: string, varde: string | null, doxygen: string | null];

export interface Cause {
  reason: string;
  /** By name of the fixture. */
  fixtures: Record<string, Entry[]>;
}

export const causes: Cause[] = [
  {
    reason: "Doxygen doesn't recognise a concept in front of a template parameter as a link. We do",
    fixtures: {
      "abbreviated": [
        ["f::both(T, Any auto)", "templateParams[0].concept", "f::Any", null],
        ["f::Values", "templateParams[0].concept", "f::Any", null],
        ["f::Values", "templateParams[1].concept", "f::Same", null],
      ],
      "aliases": [
        ["f::Nested", "templateParams[1].concept", "f::Any", null],
      ],
      "class-specializations": [
        ["f::Box<T,7>", "templateParams[0].concept", "f::Any", null],
      ],
      "concept-docs": [
        ["f::use(T)", "templateParams[0].concept", "f::Sized", null],
      ],
      "constraints": [
        ["f::calc(const M&, Number, I)", "templateParams[0].concept", "f::Model", null],
        ["f::same_name(T)", "templateParams[0].concept", "f::Model", null],
      ],
      "out-of-class": [
        ["f::Box", "templateParams[0].concept", "f::C", null],
        ["f::Box::put(U)", "templateParams[0].concept", "f::C", null],
      ],
      "overload-anchors": [
        ["f::put(T)", "templateParams[0].concept", "f::Small", null],
        ["f::put(T)", "templateParams[0].concept", "f::Big", null],
      ],
    },
  },
  {
    reason: "Doxygen adds the first comment after `@{` to the block when no blank line separates them. We give it to the declaration that follows, and warn (SPEC.md section 4.4)",
    fixtures: {
      "case-collisions": [
        ["f::in_family()", "docs", "documented\nbrief: In a family.", null],
        ["@name Thing", "docs", null, "documented\nbrief: In a family."],
      ],
      "family-conflicts": [
        ["f::both()", "docs", "documented\nbrief: In the first.", null],
        ["f::both(int)", "docs", "documented\nbrief: In the second.", null],
        ["f::third()", "docs", "documented\nbrief: In the third.", null],
        ["@name First", "docs", null, "documented\nbrief: In the first."],
        ["@name Second", "docs", null, "documented\nbrief: In the second."],
        ["@name Third", "docs", null, "documented\nbrief: In the third."],
      ],
      "group-blocks": [
        ["f::four()", "docs", "documented\nbrief: Four.", null],
        ["f::five", "docs", "documented\nbrief: Five.", null],
        ["group core", "docs.body", "", "Four."],
        ["@name Block", "docs", null, "documented\nbrief: Five."],
      ],
      "name-blocks": [
        ["f::small", "docs", "documented\nbrief: Small.", null],
        ["f::A::get() const", "docs", "documented\nbrief: Gets it.", null],
        ["@name Sizes", "docs", null, "documented\nbrief: Small."],
        ["@name Access in f::A", "docs.body", "", "Gets it."],
      ],
    },
  },
  {
    reason: "Doxygen finds no overloaded or unparenthesised function for `@copydoc`, no comment with several lines for `@copybrief`, and nothing in concepts. We copy from every symbol that has one meaning",
    fixtures: {
      "concept-docs": [
        ["f::use(T)", "docs.body", "Something with a size.", ""],
        ["f::use(T)", "docs.tparams[T]", "The type.", null],
      ],
      "copydoc": [
        ["f::brief(int)", "docs", "documented\nbrief: Source [K]", null],
        ["f::fewer(int)", "docs", "documented\nbrief: Source [K]\nbody: Its body, see far().\nreturns: A result [Pa]\nparams[x]: An x.", null],
        ["f::value", "docs", "documented\nbrief: Source [K]\nbody: Its body, see far().\nreturns: A result [Pa]", null],
        ["f::picks(double)", "docs", "documented\nbrief: For double.", null],
      ],
    },
  },
  {
    reason: "We take an own `@param` instead of a copied one. Doxygen shows both",
    fixtures: {
      "copydoc": [
        ["f::own(int, int)", "docs.params[x#2]", null, "An x."],
      ],
    },
  },
  {
    reason: "`@copydetails` of a comment with `///` also copies the brief description in Doxygen. We copy only the rest",
    fixtures: {
      "copydoc": [
        ["f::details(int, int)", "docs.brief", "Own.", "Own. Source [K]"],
      ],
    },
  },
  {
    reason: "Doxygen loses this comment. We attach it to what it stands next to",
    fixtures: {
      "attach-comments": [
        ["f::Mode", "docs", "documented\nbrief: After the enum.", null],
      ],
      "attach-params": [
        ["f::both(T)", "docs", "documented\ntparams[T]: A type.\ntparams[N]: A number.", null],
      ],
      "redeclared-docs": [
        ["f::B", "docs", "documented\nbrief: Before a declaration.", null],
      ],
    },
  },
  {
    reason: "The comment is next to nothing that can be documented. Doxygen gives it to a neighbour; we report it as `orphan-comment`",
    fixtures: {
      "attach-orphans": [
        ["f::a", "docs", null, "documented\nbrief: Before a check."],
        ["f::A::x", "docs", null, "documented\nbrief: < After the brace."],
        ["f::go()", "docs", null, "documented\nbrief: In a body.\nbody: < Also in a body."],
      ],
    },
  },
  {
    reason: "The parameter is described twice. Doxygen shows both descriptions; we show the first and report the other",
    fixtures: {
      "attach-params": [
        ["f::twice(int)", "docs.params[x#2]", null, "From the side."],
      ],
      "redeclared-docs": [
        ["f::go(int)", "docs.params[x#2]", null, "From the definition."],
      ],
    },
  },
  {
    reason: "Doxygen lets a block around a declaration win from the declaration's own `@ingroup`, keeps one group for most kinds, and leaves classes out. We use the declaration's own groups, or else those of the block",
    fixtures: {
      "group-blocks": [
        ["f::two()", "groups", "extra", "core"],
        ["f::two()", "exists", null, "function"],
        ["f::Three", "groups", "core", ""],
        ["f::five", "groups", "extra", "core"],
      ],
      "page-places": [
        ["f::most", "groups", "kinds, limits", "kinds"],
      ],
    },
  },
  {
    reason: "Without a title, Doxygen shows the id of a group with a capital. We show it as written",
    fixtures: {
      "group-blocks": [
        ["group extra", "title", "extra", "Extra"],
      ],
    },
  },
  {
    reason: "In `struct { ... } point;`, Doxygen gives the comment to the struct, which has no name. We give it to the variable",
    fixtures: {
      "anonymous-members": [
        ["f::A::(anonymous)", "docs", null, "documented\nbrief: Its position."],
        ["f::A::point", "docs", "documented\nbrief: Its position.", null],
      ],
    },
  },
  {
    reason: "For `typedef struct { ... } A;`, Doxygen shows only the struct. We have the struct and the alias",
    fixtures: {
      "anonymous": [
        ["f::Named", "kind", "type-alias", "struct"],
        ["f::Named", "exists", "struct", null],
      ],
      "anonymous-members": [
        ["f::Old", "kind", "type-alias", "struct"],
        ["f::Old", "docs", null, "documented\nbrief: A C struct."],
        ["f::Old", "exists", "struct", null],
      ],
    },
  },
  {
    reason: "Anonymous namespaces are internal to one file, so we hide them. Doxygen was told to show them",
    fixtures: {
      "anonymous": [
        ["f::(anonymous)", "exists", null, "namespace"],
        ["f::(anonymous)::Local", "exists", null, "struct"],
      ],
      "visibility": [
        ["f::(anonymous)", "exists", null, "namespace"],
        ["f::(anonymous)::unnamed", "exists", null, "variable"],
      ],
    },
  },
  {
    reason: "`@internal` hides what follows it, and Doxygen was told to show it",
    fixtures: {
      "visibility": [
        ["f::partly()", "docs.body", "", "Not this part."],
        ["f::Secret", "exists", null, "struct"],
        ["f::Secret::member", "exists", null, "field"],
      ],
    },
  },
  {
    reason: "Doxygen documents `[[deprecated]]` as if it were a comment. We list it with the attributes",
    fixtures: {
      "attributes": [
        ["f::two(int)", "docs", null, "documented"],
        ["f::Block::count", "docs", null, "documented\ndeprecated[0]: old"],
        ["f::Code::bad", "docs", null, "documented\ndeprecated[0]: x, y"],
        ["f::Old", "docs", null, "documented"],
      ],
      "namespaces": [
        ["f::old", "docs", null, "documented"],
        ["g", "docs", null, "documented\ndeprecated[0]: x"],
      ],
    },
  },
  {
    reason: "Doxygen leaves out classes, enums and functions that are only declared, or for which it can't read the declaration. Clang can",
    fixtures: {
      "attach-orphans": [
        ["f::Other", "exists", "struct", null],
      ],
      "classes": [
        ["f::Forward", "exists", "class", null],
      ],
      "enums": [
        ["f::Opaque", "exists", "enum", null],
      ],
      "friends": [
        ["f::Peer", "exists", "struct", null],
      ],
    },
  },
  {
    reason: "Doxygen makes this up. It is not in the header, or is a second mention of something else",
    fixtures: {
      "declarators": [
        ["f::Bits::__pad0__", "exists", null, "field"],
      ],
      "enums": [
        ["f::Scoped", "exists", null, "enum"],
      ],
      "file-comments": [
        ["g", "exists", null, "namespace"],
      ],
      "friends": [
        ["f::A::Known", "exists", null, "field"],
      ],
      "ignored": [
        ["f::Derived::Base(int)", "exists", null, "method"],
        ["f::Derived::go()", "exists", null, "method"],
        ["f::Derived::hidden()", "exists", null, "method"],
        ["f::asm(\"\")", "exists", null, "function"],
      ],
      "inheritance": [
        ["std", "exists", null, "namespace"],
      ],
      "namespaces": [
        ["f::old::c", "exists", null, "variable"],
        ["g::a", "exists", null, "variable"],
      ],
      "usings": [
        ["f::A::Base(int)", "exists", null, "method"],
        ["f::A::go()", "exists", null, "method"],
        ["f::A::go(int)", "exists", null, "method"],
        ["f::A::size", "exists", null, "field"],
        ["f::A::type", "exists", null, "type-alias"],
        ["f::A::tell()", "exists", null, "method"],
        ["f::A::inner", "exists", null, "field"],
        ["f::A::help()", "exists", null, "method"],
        ["f::A::E", "exists", null, "enum"],
        ["f::C::Table(int)", "exists", null, "method"],
        // Doxygen shows no block whose using declarations name nothing that it knows.
        ["@name Of the other in f::B", "exists", "section", null],
      ],
      "out-of-class": [
        ["f::count", "exists", null, "variable"],
      ],
      "redeclared": [
        ["f::get(Other)", "exists", null, "function"],
      ],
      "structured-bindings": [
        ["f::auto", "exists", null, "variable"],
      ],
    },
  },
  {
    reason: "Doxygen copies the members of a class template into its specialisations",
    fixtures: {
      "class-specializations": [
        ["f::Box<Item,1+two>::value", "exists", null, "field"],
        ["f::Box<T,7>::value", "exists", null, "field"],
        ["f::Box<T*,two>::value", "exists", null, "field"],
        ["f::Box<Item,1+two>::go()", "exists", null, "method"],
        ["f::Box<T,7>::go()", "exists", null, "method"],
        ["f::Box<T*,two>::go()", "exists", null, "method"],
      ],
      "link-clashes": [
        ["f::Many<int>::primary", "exists", null, "field"],
      ],
    },
  },
  {
    reason: "Doxygen misreads the code, where Clang does not",
    fixtures: {
      "aliases": [
        ["f::Limited", "constraints[0]", "Any<T>", null],
      ],
      "attributes": [
        ["f::four()", "exists", "function", null],
        ["f::__attribute__((noinline))", "exists", null, "function"],
      ],
      "class-specializations": [
        ["f::Box<T,7>", "exists", "class", null],
      ],
      "constraints": [
        ["f::expression(T)", "constraints[0]", "requires(T t){{t.size()}->lib::same<int>;}||false", "false"],
      ],
      "functions": [
        ["f::choose(int)", "exists", "function", null],
        ["f::choose", "exists", null, "variable"],
      ],
      // Where the header writes `_Pragma` and `__attribute__` itself. The macros are below.
      "macro-parts": [
        ["f::direct()", "exists", "function", null],
        ["f::Older", "exists", "type-alias", null],
        ["f::Level::middle", "exists", "enumerator", null],
        ["f::spaced", "exists", "variable", null],
        ["f::_Pragma(\"GCC diagnostic push\")", "exists", null, "function"],
        ["f::_Pragma(\"GCC diagnostic pop\")", "exists", null, "function"],
        ["f::Level::__attribute__", "exists", null, "enumerator"],
        ["f::__attribute__((aligned(8)))", "exists", null, "function"],
      ],
      "special-members": [
        ["f::Holder::Holder(T)", "exists", "constructor", null],
        ["f::Holder::explicit(sizeof(T), 4)", "exists", null, "method"],
      ],
      "templates": [
        ["f::less(Array<T,N>)", "exists", "function", null],
      ],
      "unusual": [
        ["f::global(T)", "constraints[0]", "::f::C<T>", null],
        ["f::dependent(T)", "constraints[0]", "T::template holds<T>", "T::template"],
        ["f::declared(int)", "exists", "function", null],
        ["f::declared", "exists", null, "variable"],
      ],
      "unusual-parts": [
        ["f::A::operator Fn<void(int)>() const", "exists", "conversion", null],
        ["f::A::operator decltype(1+(2))() const", "exists", "conversion", null],
        ["f::Box", "exists", "struct", null],
        ["f::Bag", "exists", "struct", null],
        ["f::pick(int, int)", "exists", "function", null],
        ["f::taken()", "exists", "function", null],
        ["f::on(void(*)(int)noexcept)", "exists", "function", null],
        ["f::made()", "exists", "function", null],
        ["f::Quiet", "exists", "type-alias", null],
        ["f::Bits", "exists", "struct", null],
        ["f::Bits::high", "exists", "field", null],
        ["f::Bits::low", "exists", "field", null],
        ["f::Bits::x", "exists", "field", null],
        ["f::Bits::y", "exists", "field", null],
        ["f::status", "exists", "variable", null],
        ["f::control", "exists", "variable", null],
        ["f::first", "exists", "variable", null],
        ["f::second", "exists", "variable", null],
        ["f::third", "exists", "variable", null],
        ["f::load(int)", "exists", "function", null],
        ["f::A::operator Fn<void(int) const", "exists", null, "conversion"],
        ["f::A::operator decltype(1+2) const", "exists", null, "conversion"],
      ],
      "variable-templates": [
        ["f::later", "constraints[0]", "lib::number<T>", null],
      ],
    },
  },
  {
    reason: "Doxygen reads a macro as code without knowing what it stands for. Clang expands it",
    fixtures: {
      "generated": [
        ["f", "exists", "namespace", null],
        ["f::go(int)", "exists", "function", null],
        ["f::go_tag", "exists", "struct", null],
        ["f::go_tag::field", "exists", "field", null],
        ["f::S", "exists", "struct", null],
        ["f::S::size() const", "exists", "method", null],
        ["f::S::weight() const", "exists", "method", null],
        ["f::S::after", "exists", "field", null],
        ["f::S::size_", "exists", "field", null],
        ["f::S::weight_", "exists", "field", null],
        ["F_DECLARE(go)", "exists", null, "function"],
        ["S", "exists", null, "struct"],
        ["S::after", "exists", null, "field"],
        ["S::size_", "exists", null, "field"],
        ["S::weight_", "exists", null, "field"],
      ],
      "generated-members": [
        ["f::A::A(const A&)", "exists", "constructor", null],
        ["f::A::~A()", "exists", "destructor", null],
        ["f::A::late() const &&", "exists", "method", null],
        ["f::Number", "exists", "type-alias", null],
        ["f::Child", "exists", "struct", null],
        ["f::go(int, double)", "exists", "function", null],
        ["f::four", "exists", "variable", null],
        ["f::aligned", "exists", "variable", null],
        ["f::marked", "exists", "variable", null],
        ["f::A::F_LATE(late)", "exists", null, "method"],
        ["f::F_ALIAS(Number)", "exists", null, "function"],
        ["f::F_DERIVED(Child, Base)", "exists", null, "function"],
        ["f::F_DECL(go)", "exists", null, "function"],
        ["f::F_ARRAY", "exists", null, "variable"],
        ["f::F_ALIGN(8)", "exists", null, "function"],
        ["f::F_UNUSED", "exists", null, "variable"],
      ],
      "macro-parts": [
        ["f::within()", "exists", "function", null],
        ["f::nested()", "exists", "function", null],
        ["f::Last", "exists", "class", null],
        ["f::Last::a", "exists", "field", null],
        ["f::Alone", "exists", "struct", null],
        ["f::Alone::b", "exists", "field", null],
        ["f::Old", "exists", "type-alias", null],
        ["f::Level::low", "exists", "enumerator", null],
        ["f::Level::high", "exists", "enumerator", null],
        ["f::Window::refresh()", "exists", "method", null],
        ["f::Window::closed()", "exists", "method", null],
        ["f::inner", "kind", "namespace", "variable"],
        ["f::inner::z()", "exists", "function", null],
        ["f::Zone", "kind", "enum", "variable"],
        ["f::Zone::a", "exists", "enumerator", null],
        ["f::Shown", "kind", "struct", "variable"],
        ["f::Plain", "kind", "struct", "variable"],
        ["f::Plain::x", "exists", "field", null],
        ["f::Both", "exists", "struct", null],
        ["within()", "exists", null, "function"],
        ["f::F_FINAL", "exists", null, "struct"],
        ["f::F_FINAL::a", "exists", null, "field"],
        ["f::F_FINAL::b", "exists", null, "field"],
        ["f::F_LATER", "exists", null, "type-alias"],
        ["f::Level::F_VALUE", "exists", null, "enumerator"],
        ["f::Window::__pad0__", "exists", null, "field"],
        ["f::Window::__pad1__", "exists", null, "field"],
        ["f::F_TEMPLATE_OF(T, class U)", "exists", null, "function"],
      ],
    },
  },
  {
    reason: "Both say the same in another form",
    fixtures: {
      "inheritance": [
        ["f::E", "bases[0].args", "", "<int>"],
        ["f::Crtp", "bases[2]", "public Box<T>::In", "public f::Box::In"],
      ],
      "macro-parts": [
        ["F_TEMPLATE_OF", "params[0].name", "", "..."],
        ["F_TEMPLATE_OF", "params[0].type", "...", ""],
      ],
      "macros": [
        ["F_LOG", "params[1].name", "", "..."],
        ["F_LOG", "params[1].type", "...", ""],
        ["F_GNU", "params[0].name", "args", "args..."],
        ["F_GNU", "params[0].type", "...", ""],
        ["F_NONE", "params[0].name", null, ""],
        ["F_NONE", "params[0].type", null, ""],
      ],
      "members": [
        ["f::A::self(const A&, int)", "exists", "method", null],
        ["f::A::any(Self&&)", "exists", "method", null],
        ["f::A::self(this const A&, int)", "exists", null, "method"],
        ["f::A::any(this Self&&)", "exists", null, "method"],
      ],
      "packs": [
        ["f::sizes(Holders<int>...)", "exists", "function", null],
        ["f::sizes(Holders<int>)", "exists", null, "function"],
      ],
      // `not`, `and` and `and_eq` are other spellings of these operators.
      "unusual-parts": [
        ["f::A::operator!() const", "exists", "method", null],
        ["f::A::operator&&(A) const", "exists", "method", null],
        ["f::A::operator&=(A)", "exists", "method", null],
        ["f::A::operator not() const", "exists", null, "method"],
        ["f::A::operator and(A) const", "exists", null, "method"],
        ["f::A::operator and_eq(A)", "exists", null, "method"],
      ],
    },
  },
  {
    reason: "Doxygen gives a comment in a concept to the code after it, also with `///<`, and also when only `}` follows. We follow the usual rules",
    fixtures: {
      "concept-docs": [
        ["f::Sized", "requirements[1]", "documented\nbrief: Can be empty.\ncode: {t.empty()}", null],
        ["f::Other", "requirements[0]", null, "documented\nbrief: About nothing."],
      ],
      "concepts": [
        ["f::Model", "requirements[1]", "documented\nbrief: The size.\ncode: {e.size()}noexcept", null],
      ],
    },
  },
  {
    reason: "Defined outside its class, where Doxygen forgets that it is private",
    fixtures: {
      "classes": [
        ["f::Outer::Deep", "access", "private", "public"],
      ],
    },
  },
  {
    reason: "Doxygen lists the constraint of the class at each member that is defined outside it. We show it only at the class",
    fixtures: {
      "out-of-class": [
        ["f::Box::go(T) const", "constraints[0]", null, "(sizeof(T)>0)"],
        ["f::Box::put(U)", "constraints[0]", null, "(sizeof(T)>0)"],
        ["f::Box::In", "constraints[0]", null, "(sizeof(T)>0)"],
        ["f::Box::operator T() const", "constraints[0]", null, "(sizeof(T)>0)"],
      ],
    },
  },
  {
    reason: "Doxygen drops the leading `::` of a name, and a paragraph's end after `\\anchor`",
    fixtures: {
      "link-explicit": [
        ["f::one()", "docs.brief", "One.", "One. See two, the other, Calculus, first and this."],
        ["f::one()", "docs.body", "See two, the other, Calculus, first and this.", ""],
      ],
      "link-scopes": [
        ["f::inner::again()", "docs.brief", "outer, inner::again, ::f::outer and ::outer.", "outer, inner::again, f::outer and outer."],
      ],
    },
  },
  {
    reason: "Two comments are about one file. We put the one in the file itself first; Doxygen takes them in the order of reading",
    fixtures: {
      "file-comments": [
        ["file b.hpp", "docs.brief", "The second header.", "From another file."],
        ["file b.hpp", "docs.body", "From another file.", "The second header."],
      ],
    },
  },
  {
    reason: "The comment opens the file, and an `#include` or another comment stands between it and the first declaration. We take it to be about the file, even without `@file`; Doxygen takes it for the declaration",
    fixtures: {
      "file-openings": [
        ["f", "docs.body", "", "Everything about apples. See f::pick()."],
        ["PEAR", "docs.brief", "Goes into the basket.", "Everything about pears."],
        ["PEAR", "docs.body", "", "Goes into the basket."],
        ["file a.hpp", "exists", "documented file", null],
        ["file b.hpp", "exists", "documented file", null],
      ],
    },
  },
  {
    reason: "The declaration and the definition name the parameter differently. We use the names of the declaration that is shown, also in the documentation",
    fixtures: {
      "redeclared-docs": [
        ["f::A::out(int)", "docs.params[n]", "A number.", null],
        ["f::A::out(int)", "docs.params[m]", null, "A number."],
        ["f::later(int, int)", "params[1].name", "c", "b"],
      ],
    },
  },
];

export const acceptedIn = (fixture: string): AcceptedDifference[] =>
  causes.flatMap(({ reason, fixtures }) =>
    (fixtures[fixture] ?? []).map(([subject, aspect, varde, doxygen]) => ({ subject, aspect, varde, doxygen, reason })));
