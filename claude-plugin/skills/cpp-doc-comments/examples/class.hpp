#pragma once
#include <cstddef>
#include <string>

namespace examples {

/// Tank that is filled and emptied, but never beyond its limits.
///
/// Not safe for use from several threads at once.
///
/// @code
/// examples::Tank tank{2.0};
/// tank.fill(0.5);
/// @endcode
///
/// @invariant The content is between zero and the capacity.
class Tank {
 public:
  /// Settings that can change later.
  struct Settings {
    double warning_level = 0.9; ///< Fraction of the capacity above which is_almost_full() is true [-].
    std::string label;          ///< Name for messages. May be empty.
  };

  /// Makes an empty tank.
  /// @param capacity Largest volume that fits [m^3].
  /// @pre `capacity` is positive.
  explicit Tank(double capacity);

  /// Adds liquid, up to the capacity.
  /// @param volume How much to add [m^3].
  /// @return How much did not fit [m^3].
  double fill(double volume);

  /// Whether the content is above Settings::warning_level.
  /// @return True if so.
  [[nodiscard]] bool is_almost_full() const noexcept;

  /// @name Comparison
  /// Tanks are compared by their content, whatever their capacity.
  /// @{

  /// Whether both contain the same volume.
  /// @param other Another tank.
  /// @return True if so.
  bool operator==(const Tank& other) const noexcept;

  /// @}

 private:
  double capacity_;    ///< Largest volume that fits [m^3].
  double content_ = 0; ///< Volume of the liquid now [m^3].
};

} // namespace examples
