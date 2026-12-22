/// @file
/// Everything here is as it should be.
#pragma once

/// @defgroup physics Physics
/// Everything about matter.

/// @defgroup entropy Entropy
/// Entropy and its derivatives.
/// @ingroup physics

namespace f {

/// @name Pressure
/// Pressure and its partial derivatives.
/// @{

/// Pressure \f$p = cRT\f$ of an ideal gas.
///
/// @param c Molar concentration [mol/m^3].
/// @param T Temperature [K].
/// @return Pressure [Pa].
/// @pre `T` is positive.
///
/// @snippet use.cpp go
double pressure(double c, double T);

/// Temperature derivative of pressure().
///
/// @param c Molar concentration, held constant [mol/m^3].
/// @param T Temperature [K].
/// @return Derivative [Pa/K].
double pressure_dT(double c, double T);

/// @}

/// Entropy, see @ref f::Box.
/// @ingroup entropy
/// @param range Allowed range `[0, 1]`.
/// @return Molar entropy [J/(mol K)].
double entropy(double range);

/// Holds something.
/// @tparam T What it holds.
template <class T> struct Box {
  T value; ///< What it holds.
  int count; ///< How many there are [-].
};

// An ordinary comment about nothing.

} // namespace f
