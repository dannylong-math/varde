#pragma once
#include <concepts>

namespace examples {

/// A model of a spring, from which the force and the energy can be computed.
///
/// Implementations must give the same results for the same input.
///
/// @tparam S The model.
template <class S>
concept Spring = requires(const S spring, double x) {
  /// Force at the extension `x`. Negative when it pulls back.
  { spring.force(x) } -> std::convertible_to<double>;
  /// Energy that is stored at the extension `x`. Zero at rest.
  { spring.energy(x) } -> std::convertible_to<double>;
};

} // namespace examples
