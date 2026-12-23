#pragma once

namespace examples {

/// What to do with a value outside the range of a table.
enum class OutOfRange {
  clamp,       ///< Use the nearest value in the table.
  extrapolate, ///< Continue the last segment as a straight line.
  /// Throw `std::out_of_range`.
  fail,
};

} // namespace examples
