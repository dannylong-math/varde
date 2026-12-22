#pragma once

/// @defgroup mechanics Mechanics
/// Bodies and what moves them.

/// @defgroup momentum Momentum
/// Momentum \f$p = m v\f$ and its derivatives.
/// @ingroup mechanics

namespace examples {

/// Momentum.
/// @param m Mass [kg].
/// @param v Speed [m/s].
/// @return Momentum [kg m/s].
/// @ingroup momentum
double momentum(double m, double v);

// Not in the family, although it stands in between.

/// Volume of a ball.
/// @param r Radius [m].
/// @return Volume [m^3].
/// @ingroup mechanics
double ball_volume(double r);

/// Derivative of the momentum by the speed.
/// @param m Mass [kg].
/// @return Derivative [kg].
/// @ingroup momentum
double momentum_dv(double m);

} // namespace examples
