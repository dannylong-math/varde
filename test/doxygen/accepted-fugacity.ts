/** Where our model of Fugacity differs from Doxygen's on purpose. `test/doxygen/model.real.test.ts` uses it. */
import type { AcceptedDifference } from "./compare.ts";

const LINKS = "Doxygen shows concepts in front of a template parameter without a link. We link them";
const BASES = "Doxygen replaces the template parameter of a base class by its default value. We show what is written";
const OPENING =
  "The comment that opens the file is about the file for us, even without `@file`. Doxygen takes it for the next declaration, or drops it";

const FUNCTION = /fugacity::(?!detail::)\w+\(.*\).*/;
const base = (subject: string, varde: string, doxygen: string): AcceptedDifference =>
  ({ subject, aspect: "bases[0].args", varde, doxygen, reason: BASES });

export const accepted: AcceptedDifference[] = [
  // The 182 of SPEC.md section 11.8: 91 functions with one constraint for each part of an `EoS`.
  { subject: FUNCTION, aspect: "templateParams[0].concept", varde: "fugacity::IdealEoS", doxygen: null, count: 91, reason: LINKS },
  { subject: FUNCTION, aspect: "templateParams[1].concept", varde: "fugacity::ResidualEoS", doxygen: null, count: 91, reason: LINKS },
  { subject: "fugacity::EoS", aspect: "templateParams[0].concept", varde: "fugacity::IdealEoS", doxygen: null, reason: LINKS },
  { subject: "fugacity::EoS", aspect: "templateParams[1].concept", varde: "fugacity::ResidualEoS", doxygen: null, reason: LINKS },
  ...([["alpha", 2], ["lambda", 2], ["Psi", 0], ["dPsi_dT", 1], ["dPsi_drhoi", 1]] as const).map(([name, index]) => ({
    subject: new RegExp(`fugacity::detail::calc_${name}\\(.*\\)`), aspect: `templateParams[${index}].concept`,
    varde: "fugacity::EquationOfState", doxygen: null, reason: LINKS,
  })),
  base("fugacity::ConstantCp", "<N>", "<std::dynamic_extent>"),
  base("fugacity::Nasa7", "<N>", "<std::dynamic_extent>"),
  base("fugacity::Nasa9", "<N>", "<std::dynamic_extent>"),
  base("fugacity::BaseCubic", "<N>", "<std::dynamic_extent>"),
  base("fugacity::VanDerWaals", "<N>", "<std::dynamic_extent>"),
  base("fugacity::PengRobinson", "<PengRobinson<N>,N>", "<PengRobinson<std::dynamic_extent>,std::dynamic_extent>"),
  { subject: /file include\/fugacity\/.*\.hpp/, aspect: "exists", varde: "documented file", doxygen: null, count: 15, reason: OPENING },
  {
    subject: "FUGACITY_ASSERT", aspect: "docs.brief", reason: OPENING,
    varde: "Check a programmer precondition in debug builds.",
    doxygen: "Runtime precondition checks. Check a programmer precondition in debug builds.",
  },
  {
    subject: "FUGACITY_ALWAYS_INLINE", aspect: "docs.brief", reason: OPENING,
    varde: /Force Clang to inline a function .* Helmholtz kernel\./,
    doxygen: /Compiler attributes used by differentiated kernels\. Force Clang to inline a function .* Helmholtz kernel\./,
  },
  { subject: "fugacity", aspect: "docs", varde: null, doxygen: /documented\nbrief: Equation-of-state model concepts\..*/s, reason: OPENING },
  { subject: "enzyme_dup", aspect: "docs", varde: null, doxygen: /documented\nbrief: File core_calculations\.hpp\..*/s, reason: OPENING },
  {
    subject: "FUGACITY_ALWAYS_INLINE", aspect: "exists", varde: null, doxygen: "macro",
    reason: "Doxygen lists both `#define`s, although one of them is in a branch that is not used",
  },
];

/** For the copy with marked families: in each, four overloads for pointers have no comment, and so no `@ingroup`. */
export const acceptedWhenTagged: AcceptedDifference[] = [
  ...accepted,
  {
    subject: /fugacity::calc_\w+\(const EoS<Ideal,Residual>&, const Number, const Number\*, .*\)/, aspect: "groups",
    varde: "", doxygen: "core", count: 44,
    reason: "Doxygen puts a whole `@name` block into the group of one of its members. We don't: SPEC.md section 7.2",
  },
];
