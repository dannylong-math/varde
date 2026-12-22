#pragma once
namespace f {

/// @name Pressure
/// All about pressure [Pa].
/// @{

/// The pressure.
double pressure(double t);
/// With a step.
double pressure(double t, double step);
/// Its slope.
double pressure_dt(double t);
/// The unit.
using Pascal = double;
/// @}

/// @name Sizes
/// @{
/// Small.
inline constexpr int small = 1;
/// @}

/// Outside.
void outside();

class A {
public:
  /// @name Access
  /// How to get at it.
  /// @{
  /// Gets it.
  int get() const;
  /// @}

  /// @name Rest
  /// Sets it.
  void set();
  void unset();
};

} // namespace f
