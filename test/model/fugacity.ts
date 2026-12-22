/**
 * What the model of a part of Fugacity should be, written by hand from its headers at commit 5d25e4d. Three pages
 * are complete: PengRobinson, EquationOfState and the Pressure family. The others are there so that links have
 * somewhere to go, and show only a summary.
 */
import type { NamedSection, Page, Symbol } from "../../src/core/model.ts";
import type { TemplateParam } from "../../src/core/raw.ts";
import { cpp, docs, equation, note, p, page, place, symbol } from "./build.ts";
import type { DocsText, ParamText } from "./build.ts";

const CORE = "include/fugacity/core/core_calculations.hpp";
const CONCEPTS = "include/fugacity/core/concepts.hpp";
const PR = "include/fugacity/residual_models/peng_robinson.hpp";
const CUBIC = "include/fugacity/residual_models/cubic.hpp";
const N = "fugacity::";
const PRID = `${N}PengRobinson`;

const tparam = (introducer: string, name: string, value: string | null = null): TemplateParam => ({
  kind: introducer === "std::size_t" ? "value" : "type",
  name,
  introducer: cpp(introducer),
  isPack: false,
  default: value === null ? null : cpp(value),
  range: place(CORE, 1),
});

// ---------------------------------------------------------------- PengRobinson

const example = `
using PR = fugacity::PengRobinson<2>;
const std::array<PR::SpeciesInput, 2> species{{
    {.T_c = 190.564, .P_c = 4.5992e6, .omega = 0.011},
    {.T_c = 304.1282, .P_c = 7.3773e6, .omega = 0.22394},
}};
const std::array<double, 4> kij{0.0, 0.09,
                                 0.09, 0.0};
const PR residual{species, kij};

const std::array<double, 2> x{0.4, 0.6};
const double a_res = residual.calc_helmholtz(500.0, x.data(), 300.0);

`;

const pengRobinson: Symbol[] = [
  symbol({
    id: PRID,
    kind: "class",
    name: "PengRobinson",
    parent: "fugacity",
    include: "fugacity/residual_models/peng_robinson.hpp",
    groups: ["residual-models"],
    signature:
      `template<std::size_t <<N>> = std::dynamic_extent> class {PengRobinson|${PRID}} : public ` +
      `{BaseCubic|${N}BaseCubic}<{PengRobinson|${PRID}}<<<N>>>, <<N>>>`,
    templateParams: [tparam("std::size_t", "N", "std::dynamic_extent")],
    bases: [
      {
        access: "public",
        isVirtual: false,
        type: cpp(`{BaseCubic|${N}BaseCubic}<{PengRobinson|${PRID}}<<<N>>>, <<N>>>`),
        target: `${N}BaseCubic`,
      },
    ],
    at: [PR, 98],
    docs: {
      brief: "Peng-Robinson residual model.",
      body: [
        p("The molar residual Helmholtz energy is"),
        equation(String.raw`
a^\mathrm{res}
=-RT\ln(1-b_m c)
-\frac{a_m}{b_m(\Delta_1-\Delta_2)}
\ln\!\left(\frac{1+\Delta_1b_mc}{1+\Delta_2b_mc}\right),
\qquad \Delta_{1,2}=1\mathbin{\pm}\sqrt{2}.
`),
        p("The mixture parameters are"),
        equation(String.raw`
a_m=\sum_i\sum_jx_ix_j(1-\bar{k}_{ij})
    \sqrt{a_{ii}(T)a_{jj}(T)},\qquad
b_m=\sum_i x_i b_{ii},\qquad
\bar{k}_{ij}=\frac{k_{ij}+k_{ji}}{2},
`),
        equation(String.raw`
a_{ii}(T)=a_{0,ii}
  \left[1+m_{ii}\left(1-\sqrt{T/T_{c,i}}\right)\right]^2.
`),
        p("Compute the pure-species parameters from critical properties as"),
        equation(String.raw`
  \eta_c = \left(1 + \sqrt[3]{4 - \sqrt 8} + \sqrt[3]{4 + \sqrt 8}\right)^{-1},
  \qquad
  \Omega_a = \frac{8 + 40\eta_c}{49 - 37\eta_c},
  \qquad
  \Omega_b = \frac{\eta_c}{3 + \eta_c},
`),
        equation(String.raw`
  a_{0,ii} = \Omega_a \frac{(R T_c)^2}{P_c},
  \qquad
  b_{ii} = \Omega_b \frac{R T_c}{P_c},
`),
        p("and compute the alpha-function coefficient from the acentric factor:"),
        equation(String.raw`
  m_{ii} = 0.37464 + 1.54226\,\omega - 0.26992\,\omega^2
  \quad \text{for } \omega \le 0.491,

  m_{ii} = 0.379642 + 1.48503\,\omega - 0.164423\,\omega^2
  + 0.016666\,\omega^3
  \quad \text{for } \omega > 0.491.
`),
        { type: "code", lang: "cpp", text: example },
      ],
      tparams: [["N", "Component count, or `std::dynamic_extent` for a runtime count."]],
    },
  }),
  symbol({
    id: `${PRID}::SpeciesInput`,
    kind: "struct",
    name: "SpeciesInput",
    parent: PRID,
    signature: `struct {SpeciesInput|${PRID}::SpeciesInput}`,
    at: [PR, 101],
    docs: { brief: "Critical properties for one species." },
  }),
  ...(
    [
      ["T_c", "Critical temperature $T_c$.", "K", 102],
      ["P_c", "Critical pressure $P_c$.", "Pa", 103],
      ["omega", String.raw`Acentric factor $\omega$.`, "-", 104],
    ] as const
  ).map(([name, brief, unit, line]) =>
    symbol({
      id: `${PRID}::SpeciesInput::${name}`,
      kind: "field",
      name,
      parent: `${PRID}::SpeciesInput`,
      signature: `double {${name}|${PRID}::SpeciesInput::${name}}`,
      at: [PR, line],
      docs: { brief, unit },
    }),
  ),
  ...(["1", "2"] as const).map((index) =>
    symbol({
      id: `${PRID}::delta${index}`,
      kind: "field",
      name: `delta${index}`,
      parent: PRID,
      attributes: ["static", "constexpr"],
      signature: `static constexpr double {delta${index}|${PRID}::delta${index}} = 1.0 ${index === "1" ? "+" : "-"} std::numbers::sqrt2`,
      at: [PR, 106 + 2 * Number(index)],
      docs: { brief: String.raw`Generalized-cubic constant $\Delta_${index} = 1 ${index === "1" ? "+" : "-"} \sqrt 2$.` },
    }),
  ),
  symbol({
    id: `${PRID}::PengRobinson~array`,
    kind: "constructor",
    name: "PengRobinson",
    parent: PRID,
    attributes: ["explicit"],
    constraints: [cpp("(<<N>> != std::dynamic_extent)")],
    signature:
      `explicit {PengRobinson|${PRID}::PengRobinson~array}(const std::array<{SpeciesInput|${PRID}::SpeciesInput}, <<N>>>& <<inputs>>, ` +
      `const std::array<double, <<N>> * <<N>>>& <<kij>> = {}) requires(<<N>> != std::dynamic_extent)`,
    at: [PR, 120],
    docs: {
      brief: "Construct a fixed-size model from critical properties.",
      params: [
        ["inputs", `One \`SpeciesInput|${PRID}::SpeciesInput\` per species.`],
        [
          "kij",
          String.raw`Full row-major $N \times N$ binary-interaction matrix $k_{ij}$ [-], stored as ` +
            "`kij[i*N + j]`. The default matrix is zero. The model uses its symmetric part.",
        ],
      ],
    },
  }),
  symbol({
    id: `${PRID}::PengRobinson~span`,
    kind: "constructor",
    name: "PengRobinson",
    parent: PRID,
    attributes: ["explicit"],
    constraints: [cpp("(<<N>> == std::dynamic_extent)")],
    signature:
      `explicit {PengRobinson|${PRID}::PengRobinson~span}(std::span<const {SpeciesInput|${PRID}::SpeciesInput}> <<inputs>>, ` +
      `std::span<const double> <<kij>> = {}) requires(<<N>> == std::dynamic_extent)`,
    at: [PR, 134],
    docs: {
      brief: "Construct a runtime-size model from critical properties.",
      params: [
        ["inputs", `One \`SpeciesInput|${PRID}::SpeciesInput\` per species.`],
        [
          "kij",
          String.raw`Full row-major $n \times n$ binary-interaction matrix $k_{ij}$ [-], or an empty span for a zero ` +
            "matrix. Supply exactly `inputs.size() * inputs.size()` entries.",
        ],
      ],
    },
  }),
  symbol({
    id: `${PRID}::Base`, kind: "type-alias", name: "Base", parent: PRID, access: "private", at: [PR, 141],
    signature: `using {Base|${PRID}::Base} = {BaseCubic|${N}BaseCubic}<{PengRobinson|${PRID}}<<<N>>>, <<N>>>`,
  }),
  symbol({
    id: `${PRID}::Pure`, kind: "type-alias", name: "Pure", parent: PRID, access: "private", at: [PR, 142],
    signature: `using {Pure|${PRID}::Pure} = {Base|${PRID}::Base}::PureSpecies`,
  }),
  symbol({
    id: `${PRID}::to_pure`, kind: "method", name: "to_pure", parent: PRID, access: "private", at: [PR, 145],
    signature: `static {Pure|${PRID}::Pure} {to_pure|${PRID}::to_pure}(const {SpeciesInput|${PRID}::SpeciesInput}& <<in>>)`,
  }),
  symbol({
    id: `${PRID}::to_pure_all~array`, kind: "method", name: "to_pure_all", parent: PRID, access: "private", at: [PR, 159],
    constraints: [cpp("(<<N>> != std::dynamic_extent)")],
    signature:
      `static std::array<{Pure|${PRID}::Pure}, <<N>>> {to_pure_all|${PRID}::to_pure_all~array}(const ` +
      `std::array<{SpeciesInput|${PRID}::SpeciesInput}, <<N>>>& <<inputs>>) requires(<<N>> != std::dynamic_extent)`,
  }),
  symbol({
    id: `${PRID}::to_pure_all~span`, kind: "method", name: "to_pure_all", parent: PRID, access: "private", at: [PR, 169],
    constraints: [cpp("(<<N>> == std::dynamic_extent)")],
    signature:
      `static std::vector<{Pure|${PRID}::Pure}> {to_pure_all|${PRID}::to_pure_all~span}(std::span<const ` +
      `{SpeciesInput|${PRID}::SpeciesInput}> <<inputs>>) requires(<<N>> == std::dynamic_extent)`,
  }),
];

// ---------------------------------------------------------------- EquationOfState

const requirements = [
  "{ <<eos>>.calc_partial_helmholtz(<<partial_mole_concentrations>>, <<temperature>>, <<out_array>>) } -> std::same_as<void>;",
  "{ <<eos>>.calc_helmholtz_density(<<partial_mole_concentrations>>, <<temperature>>) } -> std::convertible_to<double>;",
  "{ <<eos>>.calc_helmholtz(<<mole_concentration>>, <<mole_fractions>>, <<temperature>>) } -> std::convertible_to<double>;",
  "{ <<eos>>.size() } -> std::convertible_to<std::size_t>;",
];

const concepts: Symbol[] = [
  symbol({
    id: `${N}EquationOfState`,
    kind: "concept",
    name: "EquationOfState",
    parent: "fugacity",
    include: "fugacity/core/concepts.hpp",
    groups: ["core"],
    signature:
      `template<class <<E>>> concept {EquationOfState|${N}EquationOfState} = requires(const <<E>>& <<eos>>, const double ` +
      `<<mole_concentration>>, const double* <<mole_fractions>>, const double* <<partial_mole_concentrations>>, const double ` +
      `<<temperature>>, double* <<out_array>>) { ${requirements.join(" ")} }`,
    templateParams: [tparam("class", "E")],
    requirements: requirements.map((tokens) => ({ tokens: cpp(tokens), docs: null })),
    at: [CONCEPTS, 56],
    docs: {
      brief: "Require the common interface for an ideal or residual model.",
      body: [
        p("Implement the three calculation functions as templates over a floating-point number type. The concept checks the following interface with `double`:"),
        p("Required members:"),
        {
          type: "list",
          ordered: false,
          start: 1,
          items: [
            [p("`calc_helmholtz(c, x, T)` returns molar Helmholtz energy $a$ [J/mol]. Here `c` is molar concentration [mol/m^3], `x` points to the mole fractions [-], and `T` is temperature [K].")],
            [p(String.raw`${"`calc_helmholtz_density(rho_i, T)`"} returns Helmholtz energy density $\Psi$ [J/m^3]. ${"`rho_i`"} points to partial molar concentrations [mol/m^3].`)],
            [p(String.raw`${"`calc_partial_helmholtz(rho_i, T, out)`"} writes a per-component decomposition $\Psi_i$ [J/m^3] satisfying $\sum_i\Psi_i=\Psi$.`)],
            [p("`size()` returns the component count.")],
          ],
        },
        p("Keep the molar and density forms consistent:"),
        equation(String.raw`
\Psi(\boldsymbol{\rho},T)=c\,a(c,\boldsymbol{x},T),\qquad
c=\sum_i\rho_i,\qquad x_i=\rho_i/c.
`),
      ],
    },
  }),
  symbol({
    id: `${N}IdealEoS`, kind: "concept", name: "IdealEoS", parent: "fugacity", include: "fugacity/core/concepts.hpp",
    groups: ["core"], at: [CONCEPTS, 70], templateParams: [tparam("class", "E")],
    signature:
      `template<class <<E>>> concept {IdealEoS|${N}IdealEoS} = std::derived_from<<<E>>, {BaseIdealEoS|${N}BaseIdealEoS}> && ` +
      `{EquationOfState|${N}EquationOfState}<<<E>>>`,
    docs: { brief: "Match an equation-of-state model marked as an ideal contribution." },
  }),
  symbol({
    id: `${N}ResidualEoS`, kind: "concept", name: "ResidualEoS", parent: "fugacity", include: "fugacity/core/concepts.hpp",
    groups: ["core"], at: [CONCEPTS, 77], templateParams: [tparam("class", "E")],
    signature:
      `template<class <<E>>> concept {ResidualEoS|${N}ResidualEoS} = {EquationOfState|${N}EquationOfState}<<<E>>> && ` +
      `!{IdealEoS|${N}IdealEoS}<<<E>>>`,
    docs: { brief: "Match an equation-of-state model that is not marked as ideal." },
  }),
];

// ---------------------------------------------------------------- Pressure

const EOS: ParamText = ["eos", "The equation of state."];
const T_POSITIVE = note("pre", "`T > 0`.");
const X_SIZE = note("pre", "`x.size() == eos.size()`");

const model = [tparam(`{IdealEoS|${N}IdealEoS}`, "Ideal"), tparam(`{ResidualEoS|${N}ResidualEoS}`, "Residual"), tparam("std::floating_point", "Number")];

function pressure(suffix: string, line: number, pointerLine: number, comment: DocsText): Symbol[] {
  const name = `calc_pressure${suffix}`;
  const isGradient = suffix === "_dx";
  const base = { kind: "function", name, parent: "fugacity", include: "fugacity/core/core_calculations.hpp", section: "pressure" } as const;
  const start = `template<{IdealEoS|${N}IdealEoS} <<Ideal>>, {ResidualEoS|${N}ResidualEoS} <<Residual>>, std::floating_point <<Number>>`;
  const eos = `const {EoS|${N}EoS}<<<Ideal>>, <<Residual>>>& <<eos>>, const <<Number>> <<c>>`;
  const result = isGradient ? "void" : "<<Number>>";
  const ids = [`${N}${name}~container`, `${N}${name}~pointer`] as const;
  return [
    symbol({
      ...base,
      id: ids[0],
      groups: ["core"],
      templateParams: [...model, tparam("typename", isGradient ? "V1" : "V")],
      signature: isGradient
        ? `${start}, typename <<V1>>, typename <<V2>>> ${result} {${name}|${ids[0]}}(${eos}, <<V1>>& <<x>>, const <<Number>> <<T>>, <<V2>>& <<gradient>>)`
        : `${start}, typename <<V>>> ${result} {${name}|${ids[0]}}(${eos}, <<V>>& <<x>>, const <<Number>> <<T>>)`,
      at: [CORE, line],
      docs: comment,
    }),
    symbol({
      ...base,
      id: ids[1],
      templateParams: model,
      signature:
        `${start}> ${result} {${name}|${ids[1]}}(${eos}, const <<Number>>* <<x>>, const <<Number>> <<T>>` +
        `${isGradient ? ", <<Number>>* <<gradient>>" : ""})`,
      at: [CORE, pointerLine],
    }),
  ];
}

const pressures: Symbol[] = [
  ...pressure("", 401, 475, {
    brief: String.raw`Pressure $p = cRT\,(1 + \lambda^{\text{res}}_{0,1})$.`,
    body: [T_POSITIVE, X_SIZE],
    params: [EOS, ["c", "Molar concentration.", "mol/m^3"], ["x", "Mole fractions.", "-"], ["T", "Temperature.", "K"]],
    returns: ["Pressure.", "Pa"],
  }),
  ...pressure("_dT", 423, 486, {
    brief: String.raw`Temperature derivative $(\partial p/\partial T)_{c,\boldsymbol{x}}$ [Pa/K].`,
    body: [T_POSITIVE, X_SIZE],
    params: [
      EOS,
      ["c", "Molar concentration [mol/m^3]. Held constant in the derivative."],
      ["x", "Mole fractions [-]. Held constant in the derivative."],
      ["T", "Temperature.", "K"],
    ],
    returns: ["Temperature derivative of pressure.", "Pa/K"],
  }),
  ...pressure("_dc", 444, 497, {
    brief: String.raw`Concentration derivative $(\partial p/\partial c)_{T,\boldsymbol{x}}$ [Pa m^3/mol].`,
    body: [T_POSITIVE, X_SIZE],
    params: [
      EOS,
      ["c", "Molar concentration.", "mol/m^3"],
      ["x", "Mole fractions [-]. Held constant in the derivative."],
      ["T", "Temperature [K]. Held constant in the derivative."],
    ],
    returns: ["Concentration derivative of pressure.", "Pa m^3/mol"],
  }),
  ...pressure("_dx", 467, 508, {
    brief: String.raw`Composition gradient $\partial p/\partial x_i$ [Pa].`,
    body: [p("Treat the mole fractions as independent coordinates."), T_POSITIVE, X_SIZE, note("pre", "`gradient.size() == eos.size()`")],
    params: [
      EOS,
      ["c", "Molar concentration [mol/m^3]. Held constant in the derivative."],
      ["x", "Mole fractions.", "-"],
      ["T", "Temperature [K]. Held constant in the derivative."],
      ["gradient", "Output composition gradient [Pa]. Overwritten."],
    ],
  }),
];

// ---------------------------------------------------------------- the rest

const others: Symbol[] = [
  symbol({
    id: "fugacity", kind: "namespace", name: "fugacity", signature: "namespace {fugacity|fugacity}", at: [CONCEPTS, 9],
  }),
  symbol({
    id: `${N}BaseCubic`, kind: "class", name: "BaseCubic", parent: "fugacity",
    include: "fugacity/residual_models/cubic.hpp", groups: ["residual-models"], at: [CUBIC, 66],
    signature: `template<class <<Derived>>, std::size_t <<N>> = std::dynamic_extent> class {BaseCubic|${N}BaseCubic} : public BaseEoS<<<N>>>`,
    docs: {
      brief: "Implement the common Helmholtz equations and mixture rules for a generalized two-parameter cubic residual model.",
      tparams: [["Derived", "Concrete cubic model."], ["N", "Component count, or `std::dynamic_extent` for a runtime count."]],
    },
  }),
  symbol({
    id: `${N}EoS`, kind: "class", name: "EoS", parent: "fugacity", include: "fugacity/core/eos_pair.hpp", groups: ["core"],
    at: ["include/fugacity/core/eos_pair.hpp", 30],
    signature: `template<{IdealEoS|${N}IdealEoS} <<Ideal>>, {ResidualEoS|${N}ResidualEoS} <<Residual>>> class {EoS|${N}EoS}`,
    templateParams: model.slice(0, 2),
    docs: { brief: "Combine an ideal and a residual model." },
  }),
];

export const symbols: Symbol[] = [...pengRobinson, ...concepts, ...pressures, ...others];

export const namedSections: NamedSection[] = [
  { id: "pressure", title: "Pressure", docs: null, parent: null, isFamily: true, location: place(CORE, 389) },
];

const summary = (brief: string) => docs({ brief }, place(CORE, 389));

export const pages: Page[] = [
  page({
    kind: "class",
    path: "fugacity/PengRobinson",
    title: "fugacity::PengRobinson",
    symbol: PRID,
    sections: [
      { anchor: "SpeciesInput", title: "SpeciesInput", symbols: [`${PRID}::SpeciesInput`] },
      { anchor: "delta1", title: "delta1", symbols: [`${PRID}::delta1`] },
      { anchor: "delta2", title: "delta2", symbols: [`${PRID}::delta2`] },
      { anchor: "PengRobinson", title: "PengRobinson", symbols: [`${PRID}::PengRobinson~array`, `${PRID}::PengRobinson~span`] },
      { anchor: "Base", title: "Base", symbols: [`${PRID}::Base`] },
      { anchor: "Pure", title: "Pure", symbols: [`${PRID}::Pure`] },
      { anchor: "to_pure", title: "to_pure", symbols: [`${PRID}::to_pure`] },
      { anchor: "to_pure_all", title: "to_pure_all", symbols: [`${PRID}::to_pure_all~array`, `${PRID}::to_pure_all~span`] },
    ],
  }),
  page({ kind: "concept", path: "fugacity/EquationOfState", title: "fugacity::EquationOfState", symbol: `${N}EquationOfState` }),
  page({
    kind: "family",
    path: "fugacity/pressure",
    title: "Pressure",
    namedSection: "pressure",
    docs: summary("Pressure and its partial derivatives."),
    sections: ["calc_pressure", "calc_pressure_dT", "calc_pressure_dc", "calc_pressure_dx"].map((name) => ({
      anchor: name,
      title: name,
      symbols: [`${N}${name}~container`, `${N}${name}~pointer`],
    })),
  }),
  page({ kind: "concept", path: "fugacity/IdealEoS", title: "fugacity::IdealEoS", symbol: `${N}IdealEoS` }),
  page({ kind: "concept", path: "fugacity/ResidualEoS", title: "fugacity::ResidualEoS", symbol: `${N}ResidualEoS` }),
  page({ kind: "class", path: "fugacity/BaseCubic", title: "fugacity::BaseCubic", symbol: `${N}BaseCubic` }),
  page({ kind: "class", path: "fugacity/EoS", title: "fugacity::EoS", symbol: `${N}EoS` }),
  page({
    kind: "topic",
    path: "core",
    title: "Core API",
    group: "core",
    docs: summary("Core concepts, equation-of-state composition, and property calculations."),
    children: ["fugacity/EquationOfState", "fugacity/IdealEoS", "fugacity/ResidualEoS", "fugacity/EoS", "fugacity/pressure"],
  }),
  page({
    kind: "topic",
    path: "residual-models",
    title: "Residual models",
    group: "residual-models",
    docs: summary("Bundled residual Helmholtz-energy contributions."),
    children: ["fugacity/BaseCubic", "fugacity/PengRobinson"],
  }),
  page({
    kind: "namespace",
    path: "fugacity",
    title: "fugacity",
    symbol: "fugacity",
    children: [
      "fugacity/BaseCubic", "fugacity/EoS", "fugacity/EquationOfState", "fugacity/IdealEoS", "fugacity/PengRobinson",
      "fugacity/pressure", "fugacity/ResidualEoS",
    ],
  }),
];

/** Anchors of single overloads and of members that are inside another symbol's box. */
export const anchors = {
  ...Object.fromEntries(
    ["", "_dT", "_dc", "_dx"].flatMap((suffix) =>
      ["container", "pointer"].map((kind, index) => [
        `${N}calc_pressure${suffix}~${kind}`,
        { page: "fugacity/pressure", anchor: `calc_pressure${suffix}-${index === 0 ? "7c1f" : "02be"}`, section: `calc_pressure${suffix}` },
      ]),
    ),
  ),
  ...Object.fromEntries(
    ["T_c", "P_c", "omega"].map((name) => [
      `${PRID}::SpeciesInput::${name}`,
      { page: "fugacity/PengRobinson", anchor: `SpeciesInput-${name}`, section: "SpeciesInput" },
    ]),
  ),
  [`${PRID}::PengRobinson~array`]: { page: "fugacity/PengRobinson", anchor: "PengRobinson-9d30", section: "PengRobinson" },
  [`${PRID}::PengRobinson~span`]: { page: "fugacity/PengRobinson", anchor: "PengRobinson-41aa", section: "PengRobinson" },
};
