#pragma once

namespace lib {

/// The brief description
/// is a paragraph. With two sentences.
///
/// The *body* has `code`, **bold** text -- and a formula \f$ a  +
/// b \f$.
/// \f[ E = mc^2 \f]
/// After the formula.
///
/// - one
/// - two
///
/// | a | b |
/// |---|---|
/// | 1 | 2 |
///
/// \f{align*}{ a &= b \f}
/// @tparam T Number type.
/// @param[in] c Concentration [mol/m^3].
/// @param[out] x, y Fractions [-].
/// @param[in,out] state Interval [0, 1] of values.
/// @return Pressure [Pa].
/// @retval 0 Nothing.
/// @throws std::logic_error If it is bad.
/// @pre First.
/// @pre Second.
/// @post Post.
/// @invariant Invariant.
/// @note Note.
/// @warning Warning.
/// @attention Attention.
/// @remark Remark.
/// @deprecated Old.
/// @since 1.0
/// @todo Later.
/// @see other
/// @par Title
/// Titled.
/// @code{.cpp}
/// if (a < b) {
///
///   run();   // now
/// }
/// @endcode
template <class T> T everything(T c, T* x, T* y, T& state);

/// @brief Explicit brief.
/// @details Explicit details.
void explicit_brief();

/// One line [K].
int one_line;

int trailing; ///< Trailing \f$T_c\f$ [K].

void nothing();

enum class Mode {
  on, /**< Is on. */
  off
};

/** @verbatim
  raw *x*
    indented
@endverbatim */
void raw();

} // namespace lib
