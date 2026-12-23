#pragma once

namespace examples {

/// Standard acceleration of free fall [m/s^2].
inline constexpr double standard_gravity = 9.80665;

/// Molar gas constant \f$R\f$, rounded to the precision of `Number` [J/(mol K)].
/// @tparam Number Floating-point type.
template <class Number> inline constexpr Number gas_constant = Number(8.31446261815324L);

/// Largest number of steps before a solver gives up.
inline constexpr int max_steps = 100;

} // namespace examples
