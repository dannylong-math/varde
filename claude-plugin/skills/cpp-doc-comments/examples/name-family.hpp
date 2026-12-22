#pragma once

namespace examples {

/// @name Kinetic energy
/// Kinetic energy \f$E = \tfrac{1}{2} m v^2\f$ and its derivatives.
/// @{

/// Kinetic energy.
/// @param m Mass [kg].
/// @param v Speed [m/s].
/// @return Energy [J].
double kinetic_energy(double m, double v);

/// Derivative of the kinetic energy by the speed.
/// @param m Mass, held constant [kg].
/// @param v Speed [m/s].
/// @return Derivative \f$m v\f$ [J s/m].
double kinetic_energy_dv(double m, double v);

/// @}

} // namespace examples
