#pragma once
/// @defgroup maths Maths
/// In a group \f$\bad\f$.
namespace f {

/// Good \f$\frac{a}{b}\f$, with a macro \f$\R\f$.
///
/// \f[
///   \begin{aligned} x &= 1 \\ y &= 2 \end{aligned}
/// \f]
void good();

/// Bad.
///
/// Text and \f$\frac{a}{\f$.
///
/// \f[ \nope{x} \f]
void bad();

namespace detail {
/// Hidden \f$\nope\f$.
void hidden();
}

} // namespace f
