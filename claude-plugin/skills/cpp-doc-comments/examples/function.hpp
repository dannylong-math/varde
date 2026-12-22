#pragma once
#include <span>

namespace examples {

/// Weighted mean \f$\bar{x} = \sum_i w_i x_i / \sum_i w_i\f$.
///
/// Adds in the given order, so the result can differ in the last digits when the values are sorted differently.
///
/// @tparam Number Floating-point type of the calculation.
/// @param values The numbers \f$x_i\f$, in any unit.
/// @param weights One weight \f$w_i\f$ for each value [-].
/// @return The mean, in the unit of `values`.
/// @pre `values` and `weights` have the same size.
/// @pre The sum of the weights is not zero.
template <class Number> [[nodiscard]] Number weighted_mean(std::span<const Number> values, std::span<const Number> weights);

} // namespace examples
