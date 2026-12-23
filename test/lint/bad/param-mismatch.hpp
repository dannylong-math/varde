#pragma once
namespace f {

/// Heats.
/// @param temprature New temperature [K].
void heat(double temperature);

/// Cools.
/// @param temperature New temperature [K].
void cool(double temperature);
/// @param temperature Another one [K].
inline void cool(double temperature) {}

} // namespace f
