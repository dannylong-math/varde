#pragma once

/** @defgroup core Core
 *  The core. */

namespace lib {

/// A number.
/// @ingroup core
template <class T> concept Number = true;

/// @brief A box of `T`.
///
/// Holds one value with \f$x > 0\f$.
///
/// @note Not empty.
///
/// @code
/// Box<int> box;
/// @endcode
template <> struct Box<int> {
  /// @name Access
  /// @{
  /// Reads the value.
  [[nodiscard]] const int& get(int i, const char* = "a<b") const& noexcept;
  static double T_c; ///< Critical temperature [K].
  /// @}
};

/// Pressure.
/// @param T, p State [K].
/// @return Result [J/(mol K)].
/// @throws std::logic_error When bad.
double pressure(const double* T, int);

} // namespace lib
