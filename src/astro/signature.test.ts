import { describe, expect, it } from "vitest";
import type { Token } from "../core/raw.ts";
import { layoutSignature } from "./signature.ts";

const SELF = "self";

/** `@name@` is the declared name, `$x$` a parameter, and the rest is text. */
function tokens(source: string): Token[] {
  return source.split(/(@[^@]+@|\$\w+\$)/).filter(Boolean).map((text): Token => {
    if (text.startsWith("@")) return { kind: "symbol", text: text.slice(1, -1), target: SELF };
    if (text.startsWith("$")) return { kind: "param", text: text.slice(1, -1) };
    return { kind: "text", text };
  });
}

/** The lines on a wide screen (`always`) or on a narrow one (all). */
function lines(source: string, screen: "wide" | "narrow", constraints: string[] = []): string[] {
  const signature = tokens(source);
  const result: string[] = [];
  for (const line of layoutSignature(signature, SELF, constraints.map(tokens))) {
    const text = line.tokens.map((token) => token.text).join("");
    if (line.break === "always" || screen === "narrow") result.push("  ".repeat(line.indent) + text);
    else result.push((result.pop() ?? "") + text);
  }
  const joined = layoutSignature(signature, SELF).flatMap((line) => line.tokens.map((token) => token.text)).join("");
  expect(joined).toBe(signature.map((token) => token.text).join(""));
  return result.map((line) => line.trimEnd());
}

describe("functions", () => {
  it("keeps a short one on one line", () => {
    expect(lines("int @f@(int $a$, int $b$)", "narrow")).toEqual(["int f(int a, int b)"]);
    expect(lines("", "wide")).toEqual([""]);
  });

  it("breaks a middling one only on a narrow screen", () => {
    const source = "double @calc_volume@(const Tree& $tree$, double $mass$) const";
    expect(lines(source, "wide")).toEqual(["double calc_volume(const Tree& tree, double mass) const"]);
    expect(lines(source, "narrow")).toEqual(["double calc_volume(", "  const Tree& tree,", "  double mass", ") const"]);
  });

  it("gives each parameter of a long one its own line, after the template header", () => {
    const source =
      "template<IdealEoS $Ideal$, ResidualEoS $Residual$> Number @calc_pressure@(const EoS<$Ideal$, $Residual$>& $eos$, " +
      "const Number $c$, std::array<double, (N > 2) ? N : 2> $x$ = {1, 2})";
    expect(lines(source, "wide")).toEqual([
      "template<IdealEoS Ideal, ResidualEoS Residual>",
      "Number calc_pressure(",
      "  const EoS<Ideal, Residual>& eos,",
      "  const Number c,",
      "  std::array<double, (N > 2) ? N : 2> x = {1, 2}",
      ")",
    ]);
  });

  it("puts constraints on their own lines", () => {
    const source =
      "template<class $T$> requires std::integral<$T$> && (sizeof($T$) > 1) constexpr auto @f@($T$ $a$) -> $T$ requires ($T${} < 3)";
    expect(lines(source, "wide", ["std::integral<$T$> && (sizeof($T$) > 1)"])).toEqual([
      "template<class T>",
      "requires std::integral<T> && (sizeof(T) > 1)",
      "constexpr auto f(T a) -> T requires (T{} < 3)",
    ]);
    expect(lines("explicit @Model@(const std::array<Input, N>& $inputs$, const Matrix& $kij$ = {}) requires(N != 0)", "wide"))
      .toEqual(["explicit Model(const std::array<Input, N>& inputs, const Matrix& kij = {})", "  requires(N != 0)"].flatMap(
        (line, at) => (at === 0 ? ["explicit Model(", "  const std::array<Input, N>& inputs,", "  const Matrix& kij = {}", ")"] : [line]),
      ));
  });

  it("isn't confused by operators, literals and missing brackets", () => {
    expect(lines("bool @operator<@(const Tree& $first$, const Tree& $second$) noexcept", "narrow")).toEqual([
      "bool operator<(", "  const Tree& first,", "  const Tree& second", ") noexcept",
    ]);
    expect(lines("std::strong_ordering @operator()@(const Tree& $first$, char $x$ = ')')", "narrow")).toEqual([
      "std::strong_ordering operator()(", "  const Tree& first,", "  char x = ')'", ")",
    ]);
    expect(lines(String.raw`void @separate@(const char* $text$ = "\",(", long $n$ = 1'000)`, "narrow")).toEqual([
      "void separate(", String.raw`  const char* text = "\",(",`, "  long n = 1'000", ")",
    ]);
    expect(lines("some_macro_that_opens(but_never_closes, and_goes_on_for_long", "wide")).toHaveLength(1);
    expect(lines("int @f@() } ) > ] a_very_long_tail_that_closes_what_it_never_opened, and more", "wide")).toHaveLength(1);
  });

  it("doesn't take = default for a definition", () => {
    expect(lines("@Tree@(const Tree& $other_tree$) noexcept = default", "narrow")).toEqual([
      "Tree(", "  const Tree& other_tree", ") noexcept = default",
    ]);
  });
});

describe("other declarations", () => {
  it("breaks before base classes", () => {
    const source = "template<std::size_t $N$ = 4> class @PengRobinson@ : public BaseCubic<PengRobinson<$N$>, $N$>, private Mixin<$N$>";
    expect(lines(source, "wide")).toEqual([
      "template<std::size_t N = 4>",
      "class PengRobinson",
      "  : public BaseCubic<PengRobinson<N>, N>,",
      "    private Mixin<N>",
    ]);
  });

  it("gives each requirement of a concept its own line", () => {
    const source =
      "template<class $E$> concept @EquationOfState@ = requires(const $E$& $eos$, const double $temperature$, double* $out_array$) " +
      "{ { $eos$.calc($out_array$) } -> std::same_as<void>; typename $E$::value_type; }";
    expect(lines(source, "wide")).toEqual([
      "template<class E>",
      "concept EquationOfState = requires(",
      "  const E& eos,",
      "  const double temperature,",
      "  double* out_array",
      ") {",
      "  { eos.calc(out_array) } -> std::same_as<void>;",
      "  typename E::value_type;",
      "}",
    ]);
    const long = "template<class $E$> concept @C@ = requires { { $e$.calc_partial(partial_mole_concentrations, temperature, out) } -> std::same_as<void>; }";
    expect(lines(long, "wide")).toEqual([
      "template<class E>",
      "concept C = requires {",
      "  { e.calc_partial(partial_mole_concentrations, temperature, out) }",
      "    -> std::same_as<void>;",
      "}",
    ]);
    expect(lines("template<class $E$> concept @C@ = requires { typename $E$::a; }", "wide")).toEqual([
      "template<class E>", "concept C = requires {", "  typename E::a;", "}",
    ]);
  });

  it("breaks a long condition at its operators", () => {
    const source = "template<class $E$> concept @IdealEoS@ = std::derived_from<$E$, BaseIdealEoS> && EquationOfState<$E$> && !Residual<$E$>";
    expect(lines(source, "wide")).toEqual([
      "template<class E>",
      "concept IdealEoS =",
      "  std::derived_from<E, BaseIdealEoS>",
      "  && EquationOfState<E>",
      "  && !Residual<E>",
    ]);
  });

  it("leaves short initialisers alone and moves long ones to the next line", () => {
    expect(lines("static constexpr double @delta1@ = 1.0 + std::numbers::sqrt2", "narrow")).toEqual([
      "static constexpr double delta1 = 1.0 + std::numbers::sqrt2",
    ]);
    expect(lines("using @Mat@ = std::conditional_t<N == std::dynamic_extent, std::vector<double>, std::array<double, N * N>>", "wide"))
      .toEqual(["using Mat =", "  std::conditional_t<N == std::dynamic_extent, std::vector<double>, std::array<double, N * N>>"]);
  });
});
