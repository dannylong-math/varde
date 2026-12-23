#pragma once

/** @defgroup outer Outer `group`
 *  About the outer group.
 *
 *  More about it. */

/** @defgroup inner Inner group
 *  @ingroup outer */

namespace lib {

/// @name Pressure
/// Pressure and its derivatives.
/// @{

/// Pressure.
/// @ingroup inner
void pressure(double x);

void pressure(const double* x);

/// @}

/// In the group.
/// @ingroup inner
struct Tag {};

/// A concept in the group.
/// @ingroup outer
template <class T> concept Any = true;

struct Holder {
  /// @name Access
  /// @{
  int get() const;
  int value; ///< The value.
  /// @}
  int other;
};

} // namespace lib
