#pragma once
namespace f {

/// The gas constant [J/(mol K)].
inline constexpr double gas = 8.314;

/// Not a unit here [K].
void go();

/// Neither [J/molK].
inline constexpr int other = 1;

struct State {
  double t; ///< Temperature [K].
  /// Pressure [Pa].
  ///
  /// With more.
  double p;
};
enum Limits {
  low = 1 ///< Lowest [K].
};

/// Sets it.
/// @param[in] t Temperature [K]
/// @param[out] p Pressure [Pa].
/// @return The density [kg/m^3]
double set(double t, double& p);

} // namespace f
