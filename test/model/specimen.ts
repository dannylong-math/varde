/**
 * An invented page with everything that the three real ones lack: every kind of block and inline text, every kind
 * of member, and names and signatures that are far too long.
 */
import type { Block, Inline, NamedSection, Page, Symbol } from "../../src/core/model.ts";
import { cpp, docs, equation, note, p, page, place, resolved, symbol, text, unresolved } from "./build.ts";

const FILE = "include/specimen/heterogeneous_multiphase_equilibrium_flash_solver.hpp";
const NAME = "HeterogeneousMultiphaseEquilibriumFlashSolverWithAutomaticDifferentiation";
const ID = `specimen::${NAME}`;
const PR = "fugacity::PengRobinson";
const VERY_LONG = "calculate_partial_molar_residual_helmholtz_energy_density_second_derivative_with_respect_to_temperature_and_composition";

const everyInline: Inline[] = [
  ...text("Plain text, then "),
  { type: "emphasis", children: text("emphasis") },
  ...text(", "),
  { type: "strong", children: [{ type: "text", text: "strong with " }, { type: "emphasis", children: text("both") }] },
  ...text(", "),
  { type: "strikethrough", children: text("struck out") },
  ...text(", `code`, a formula $x^2$, "),
  { type: "link", url: "https://example.org/", title: "An example", children: text("a link outside") },
  ...text(", "),
  { type: "link", url: "/", title: null, children: text("a link in this site") },
  ...text(", "),
  { type: "link", url: "javascript:alert(1)", title: null, children: text("a link that is not one") },
  ...text(", "),
  { type: "symbol", ref: resolved("PengRobinson", PR), children: text("a symbol") },
  ...text(", "),
  { type: "symbol", ref: unresolved("Nothing"), children: text("a symbol that nobody knows") },
  ...text(`, \`PengRobinson|${PR}\`, `),
  { type: "code", text: "Ambiguous", ref: { query: "Ambiguous", target: null, status: "ambiguous" } },
  ...text(",\nan anchor"),
  { type: "anchor", id: "an-anchor" },
  { type: "text", text: ", <b>text that looks like HTML</b>, " },
  { type: "html", html: "<kbd onclick=\"alert(1)\">raw HTML</kbd>" },
  ...text(", "),
  { type: "unknown-command", text: "@frobnicate{all}" },
  ...text(", H"),
  { type: "subscript", children: text("2") },
  ...text("O, x"),
  { type: "superscript", children: text("n") },
  ...text(", a work that nobody knows "),
  { type: "citation", key: "Nobody2020", number: null },
  ...text(" and a line break"),
  { type: "break" },
  ...text("before the last line."),
];

const everyBlock: Block[] = [
  p(everyInline),
  { type: "heading", level: 1, children: text("A heading with `code`") },
  p("The first of two paragraphs below it."),
  { type: "heading", level: 2, children: text("A smaller heading") },
  {
    type: "list",
    ordered: false,
    start: 1,
    items: [
      [p("One item.")],
      [
        p("An item with a list in it:"),
        { type: "list", ordered: true, start: 3, items: [[p("starts at three,")], [p("goes on at four.")]] },
      ],
      [p("An item with a formula:"), equation("e = m c^2")],
    ],
  },
  {
    type: "table",
    align: ["left", "right", "center", null],
    header: [text("Phase"), text("Fraction"), text("Stable"), text("Where the numbers in this table come from")],
    rows: [
      [text("Vapour"), text("0.25"), text("yes"), text("Measured, see `table_3`")],
      [text("Liquid"), text("0.75"), text("no"), text("Computed with $k_{ij} = 0$")],
    ],
  },
  {
    type: "table",
    align: ["left", null, null],
    header: [],
    caption: text("Without a header, and with a cell over two columns"),
    rows: [[text("Both phases"), text("in two columns")], [text("Vapour"), text("0.25"), text("yes")], [text("Liquid"), text("0.75"), text("no")]],
    spans: [{ row: 1, cell: 1, columns: 2, rows: 1 }],
  },
  { type: "figure", children: [{ type: "image", url: "missing.png", isFile: true, alt: "A phase diagram", title: null, width: "300px" }], caption: "A phase diagram whose file is missing" },
  equation(String.raw`
\Psi^\mathrm{res}(\boldsymbol\rho, T) = \sum_{i=1}^{N}\sum_{j=1}^{N}\sum_{k=1}^{N}\rho_i\rho_j\rho_k\,C_{ijk}(T)
+ \int_0^{1}\frac{\partial\Psi}{\partial\lambda}\,\mathrm{d}\lambda + \sum_{i=1}^{N}\rho_i\ln\frac{\rho_i}{\rho_0}
- \prod_{i=1}^{N}\left(1 - \frac{b_i\rho_i}{1 + \sqrt{T/T_{c,i}}}\right)`),
  { type: "code", lang: "cpp", text: "// A line that is far too long for a phone, and also for the width of the text on a large screen, so that it scrolls\nauto result = solver.flash({.T = 300.0, .p = 1.0e5}); /* text */\nstd::println(\"{}\", result);" },
  { type: "code", lang: "no-such-language", text: "plain text <with> & signs" },
  { type: "snippet", file: "examples/flash.cpp", tag: "flash", lang: "cpp", text: "const auto phases = solver.flash(state);" },
  { type: "snippet", file: "examples/missing.cpp", tag: "gone", lang: "cpp", text: null },
  { type: "verbatim", text: "T    p\n300  1e5   <verbatim>" },
  { type: "quote", children: [p("Each phase has the same temperature, pressure and chemical potentials.")] },
  { type: "rule" },
  { type: "html", html: "<table><tr><td>HTML is shown as text</td></tr></table>" },
  note("note", "A note."),
  note("warning", "A warning.", { type: "list", ordered: false, start: 1, items: [[p("With")], [p("a list.")]] }),
  note("attention", "Something to look out for."),
  note("remark", "A remark."),
  note("since", "Version 1.2."),
  note("todo", "Support solids."),
  note("see", `\`PengRobinson|${PR}\` for a model that works with this.`),
  { type: "note", kind: "par", title: text("Convergence for $N > 2$"), children: [p("A paragraph with its own title.")] },
];

/** A table inside the table of members. */
const LEVELS: Block = {
  type: "table",
  align: [null, null, null],
  header: [text("Level"), text("Value"), text("Steps")],
  rows: [[text("fast"), text("1e-6"), text("5")], [text("exact"), text("1e-10"), text("20")]],
};

const member = (name: string) => `${ID}::${name}`;
const self = (name: string, id = member(name)) => `{${name}|${id}}`;

export const symbols: Symbol[] = [
  symbol({
    id: "specimen", kind: "namespace", name: "specimen", signature: "namespace {specimen|specimen}", at: [FILE, 3],
    docs: { brief: "Invented declarations, for looking at the design." },
  }),
  symbol({
    id: ID,
    kind: "class",
    name: NAME,
    parent: "specimen",
    include: "specimen/heterogeneous_multiphase_equilibrium_flash_solver.hpp",
    signature:
      `template<{EquationOfState|fugacity::EquationOfState} <<Model>>, std::floating_point <<Number>> = double, std::size_t ` +
      `<<MaximumNumberOfPhases>> = 4, template<class> class <<Allocator>> = std::allocator> ` +
      `requires (<<MaximumNumberOfPhases>> > 1) class [[nodiscard("use the result")]] ${self(NAME, ID)} final : public ` +
      `{BaseCubic|fugacity::BaseCubic}<<<Model>>, <<MaximumNumberOfPhases>>>, protected virtual Observable<<<Number>>>`,
    constraints: [cpp("(<<MaximumNumberOfPhases>> > 1)")],
    bases: [
      { access: "public", isVirtual: false, type: cpp("{BaseCubic|fugacity::BaseCubic}<<<Model>>, <<MaximumNumberOfPhases>>>"), target: "fugacity::BaseCubic" },
      { access: "protected", isVirtual: true, type: cpp("Observable<<<Number>>>"), target: null },
    ],
    at: [FILE, 20],
    docs: {
      brief: "A page with everything that can be in a comment.",
      body: [...everyBlock, note("deprecated", `Use \`PengRobinson|${PR}\` instead.`), note("invariant", "At least one phase.")],
      tparams: [["Model", "The equation of state."], ["Number, MaximumNumberOfPhases", "Two described together."]],
    },
  }),
  symbol({
    id: `${ID}<double>`, kind: "class", name: NAME, parent: "specimen", specializationArgs: "<double>", specializationOf: ID,
    signature: `template<> class ${self(NAME, `${ID}<double>`)}<double>`, at: [FILE, 300],
    docs: { brief: "The version for `double`." },
  }),
  symbol({
    id: member("Status"), kind: "enum", name: "Status", parent: ID, at: [FILE, 30],
    signature: `enum class ${self("Status")} : std::uint8_t`,
    docs: { brief: "How a calculation ended." },
  }),
  ...([["converged", "Success."], ["did_not_converge_within_the_maximum_number_of_iterations", "Too many steps."], ["failed", undefined]] as const).map(
    ([name, brief], index) =>
      symbol({
        id: member(`Status::${name}`), kind: "enumerator", name, parent: member("Status"), at: [FILE, 31 + index],
        signature: `${self(name, member(`Status::${name}`))} = ${index}`,
        ...(brief === undefined ? {} : { docs: { brief } }),
      }),
  ),
  symbol({
    id: member("value_type"), kind: "type-alias", name: "value_type", parent: ID, at: [FILE, 38],
    signature: `using ${self("value_type")} = <<Number>>`,
    docs: { brief: "The number type." },
  }),
  symbol({
    id: member("tolerance_for_the_equality_of_chemical_potentials"), kind: "field", parent: ID, at: [FILE, 40],
    name: "tolerance_for_the_equality_of_chemical_potentials",
    signature: `<<Number>> ${self("tolerance_for_the_equality_of_chemical_potentials")} = 1e-8`,
    docs: { brief: "Largest difference between two phases.", unit: "J/(mol K^2)", body: [note("warning", "Values below `1e-12` never converge."), LEVELS, equation(String.raw`\left|\mu_i^\alpha - \mu_i^\beta\right| < \varepsilon`)] },
  }),
  symbol({
    id: member("undocumented"), kind: "field", name: "undocumented", parent: ID, at: [FILE, 41],
    signature: `int ${self("undocumented")}`,
  }),
  symbol({
    id: member("(union)"), kind: "union", name: "", isAnonymous: true, parent: ID, at: [FILE, 43], signature: "union",
    docs: { brief: "The last error, in one of two forms." },
  }),
  symbol({
    id: member("as_number"), kind: "field", name: "as_number", parent: member("(union)"), at: [FILE, 44],
    signature: `int ${self("as_number")}`, docs: { brief: "As a number." },
  }),
  symbol({
    id: member("as_text"), kind: "field", name: "as_text", parent: member("(union)"), at: [FILE, 45],
    signature: `const char* ${self("as_text")}`, docs: { brief: "As text." },
  }),
  symbol({
    id: member("Workspace"), kind: "class", name: "Workspace", parent: ID, access: "private", at: [FILE, 46],
    signature: `class ${self("Workspace")}`, docs: { brief: "Memory that is used again in each step." },
  }),
  symbol({
    id: member("~"), kind: "destructor", name: `~${NAME}`, parent: ID, at: [FILE, 50],
    signature: `virtual ${self(`~${NAME}`, member("~"))}() noexcept override = default`,
  }),
  symbol({
    id: member(VERY_LONG), kind: "method", name: VERY_LONG, parent: ID, at: [FILE, 60], qualifiers: ["const", "&"],
    signature:
      `template<{EquationOfState|fugacity::EquationOfState} <<OtherModel>>, std::invocable<const <<Number>>&, ` +
      `std::span<const <<Number>>, <<MaximumNumberOfPhases>>>> <<Callback>>> [[nodiscard]] constexpr ` +
      `std::expected<std::array<<<Number>>, <<MaximumNumberOfPhases>>>, {Status|${member("Status")}}> ${self(VERY_LONG)}(` +
      `const <<OtherModel>>& <<other_model_with_a_long_name>>, std::map<std::string, std::vector<std::pair<<<Number>>, std::size_t>>, ` +
      `std::less<>, <<Allocator>><std::pair<const std::string, std::vector<std::pair<<<Number>>, std::size_t>>>>>& <<results_by_component_and_phase>>, ` +
      `<<Callback>>&& <<callback>> = [](auto&&...) { return true; }, <<Number>> <<relaxation>> = <<Number>>{0.5}) const & ` +
      `noexcept(noexcept(<<callback>>(<<relaxation>>))) requires (sizeof(<<OtherModel>>) > 1) && std::default_initializable<<<OtherModel>>>`,
    docs: {
      brief: "A function with a name, a signature and parameters that are far too long.",
      body: [
        p("The text goes on below the summary."),
        note("warning", "Not safe to call from several threads."),
        note("pre", "`relaxation > 0`"),
        note("pre", "`relaxation <= 1`"),
        note("post", "`results_by_component_and_phase` has one entry for each component."),
        note("invariant", "The number of phases does not change."),
      ],
      tparams: [["OtherModel", "Another model."], ["Callback", "What to call after each step."]],
      params: [
        ["other_model_with_a_long_name", "The other model.", undefined, "in"],
        ["results_by_component_and_phase", "Everything that was computed.", "J m^3/(mol^2 K^2)", "in,out"],
        ["callback, relaxation", "Two parameters in one description.", "-", "out"],
      ],
      returns: ["The derivative for each phase, or why there is none.", "J m^3/(mol^2 K^2)"],
      retvals: [
        { value: "Status::converged", description: [p("All phases are stable.")] },
        { value: "Status::failed", description: [p("The model returned a number that isn't one.")] },
      ],
      throws: [
        { type: "std::bad_alloc", ref: unresolved("std::bad_alloc"), description: [p("Out of memory.")] },
        { type: "Status", ref: resolved("Status", member("Status")), description: [p("Never, but it has a link.")] },
      ],
    },
  }),
  symbol({
    id: member("operator()"), kind: "method", name: "operator()", parent: ID, at: [FILE, 90], qualifiers: ["const"],
    signature: `auto ${self("operator()")}(this auto&& <<self>>, <<Number>> <<T>>)`,
    docs: { brief: String.raw`Has a formula that KaTeX can't read: $\frac{1$.`, body: [equation(String.raw`\undefinedcommand{x}`)] },
  }),
  symbol({
    id: member("operator bool"), kind: "conversion", name: "operator bool", parent: ID, at: [FILE, 95],
    signature: `explicit ${self("operator bool")}() const noexcept`,
    docs: { brief: "Whether there is a result." },
  }),
  ...(["begin", "end"] as const).map((name, index) =>
    symbol({
      id: member(name), kind: "method", name, parent: ID, at: [FILE, 100 + index], section: "iteration",
      signature: `iterator ${self(name)}()`,
      docs: { brief: index === 0 ? "The first phase." : "Behind the last phase." },
    }),
  ),
  symbol({
    id: "specimen::operator==", kind: "function", name: "operator==", parent: "specimen", isFriend: true, at: [FILE, 110],
    signature: `friend bool ${self("operator==", "specimen::operator==")}(const {${NAME}|${ID}}& <<first>>, const {${NAME}|${ID}}& <<second>>)`,
  }),
  symbol({
    id: `${member("reset")}~public`, kind: "method", name: "reset", parent: ID, at: [FILE, 120],
    signature: `void ${self("reset", `${member("reset")}~public`)}()`, docs: { brief: "Starts again." },
  }),
  symbol({
    id: `${member("reset")}~protected`, kind: "method", name: "reset", parent: ID, access: "protected", at: [FILE, 121],
    signature: `void ${self("reset", `${member("reset")}~protected`)}(int <<level>>)`,
    docs: { brief: "Starts again from a level.", params: [["level", "Where to start."]] },
  }),
  symbol({
    id: member("on_step"), kind: "method", name: "on_step", parent: ID, access: "protected", section: "extension", at: [FILE, 130],
    signature: `virtual void ${self("on_step")}(<<Number>> <<residual>>) = 0`,
    docs: { brief: "Called after each step.", params: [["residual", "Size of the residual.", "J/mol"]] },
  }),
  // Not in the class.
  symbol({
    id: "specimen::MAXIMUM", kind: "variable", name: "maximum", parent: "specimen", at: [FILE, 400],
    signature: `inline constexpr double {maximum|specimen::MAXIMUM} = 12.5`, docs: { brief: "The highest pressure.", unit: "Pa" },
  }),
  symbol({
    id: "SPECIMEN_CHECK", kind: "macro", name: "SPECIMEN_CHECK", at: [FILE, 410],
    signature: "#define {SPECIMEN_CHECK|SPECIMEN_CHECK}(<<condition>>)",
    docs: { brief: "Stops the program when the condition is false.", params: [["condition", "What must be true."]] },
  }),
  symbol({
    id: "specimen::blend~1", kind: "function", name: "blend", parent: "specimen", at: [FILE, 420],
    signature: "double {blend|specimen::blend~1}(double <<a>>, double <<b>>)",
  }),
  symbol({
    id: "specimen::blend~2", kind: "function", name: "blend", parent: "specimen", at: [FILE, 425],
    signature: "double {blend|specimen::blend~2}(double <<a>>, double <<b>>, double <<share>>)",
    docs: { brief: "Mixes two numbers.", params: [["a, b", "The numbers."], ["share", "How much of `a`.", "-"]], returns: ["The mixture."] },
  }),
  symbol({
    id: "specimen::blend~3", kind: "function", name: "blend", parent: "specimen", at: [FILE, 430],
    signature: "float {blend|specimen::blend~3}(float <<a>>, float <<b>>, float <<share>>)",
    docs: { brief: "The same for `float`." },
  }),
];

export const namedSections: NamedSection[] = [
  {
    id: "iteration", title: "Iteration", parent: ID, isFamily: false, location: place(FILE, 98),
    docs: docs({ brief: "Going through the phases one by one." }, place(FILE, 98)),
  },
  {
    id: "extension", title: "Extension points", parent: ID, isFamily: false, location: place(FILE, 128),
    docs: docs({ brief: "What a derived class can change." }, place(FILE, 128)),
  },
];

const ENUMERATORS = ["converged", "did_not_converge_within_the_maximum_number_of_iterations", "failed"];
const section = (id: string, title: string, anchor = title) => ({ anchor, title, symbols: [id] });

export const pages: Page[] = [
  page({
    kind: "class",
    path: "specimen/everything",
    title: ID,
    symbol: ID,
    sections: [
      { anchor: "Status", title: "Status", symbols: [member("Status"), ...ENUMERATORS.map((name) => member(`Status::${name}`))] },
      { anchor: "union-as_number", title: "(union)", symbols: [member("(union)")] },
      section(member("as_number"), "as_number"),
      section(member("as_text"), "as_text"),
      section(member("value_type"), "value_type"),
      section(member("tolerance_for_the_equality_of_chemical_potentials"), "tolerance_for_the_equality_of_chemical_potentials"),
      section(member("undocumented"), "undocumented"),
      section(member("~"), `~${NAME}`, "destructor"),
      section(member(VERY_LONG), VERY_LONG),
      section(member("operator()"), "operator()", "operator-call"),
      section(member("operator bool"), "operator bool", "operator-bool"),
      section(member("begin"), "begin"),
      section(member("end"), "end"),
      section("specimen::operator==", "operator==", "operator-eq"),
      { anchor: "reset", title: "reset", symbols: [`${member("reset")}~public`, `${member("reset")}~protected`] },
      section(member("on_step"), "on_step"),
    ],
  }),
  page({
    kind: "class", path: "specimen/everything/Workspace", title: member("Workspace"), symbol: member("Workspace"),
  }),
  page({
    kind: "class", path: "specimen/everything-double", title: `${ID}<double>`, symbol: `${ID}<double>`,
  }),
  page({
    kind: "function", path: "specimen/blend", title: "specimen::blend",
    sections: [{ anchor: "blend", title: "blend", symbols: ["specimen::blend~1", "specimen::blend~2", "specimen::blend~3"] }],
  }),
  page({
    kind: "namespace", path: "specimen", title: "specimen", symbol: "specimen",
    sections: [section("specimen::MAXIMUM", "maximum"), section("SPECIMEN_CHECK", "SPECIMEN_CHECK")],
    children: ["specimen/everything", "specimen/everything-double", "specimen/blend"],
  }),
];

export const anchors = Object.fromEntries(
  ENUMERATORS.map((name) => [
    member(`Status::${name}`),
    { page: "specimen/everything", anchor: `Status-${name}`, section: "Status" },
  ]),
);
