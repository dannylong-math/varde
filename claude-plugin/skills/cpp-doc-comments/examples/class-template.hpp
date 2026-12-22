#pragma once
#include <array>
#include <cstddef>

namespace examples {

/// Keeps the last few values, and forgets older ones.
///
/// @tparam T Type of the values. Must have a default constructor.
/// @tparam Size How many values to keep.
template <class T, std::size_t Size> class History {
 public:
  /// Adds a value, and drops the oldest one when there are more than `Size`.
  /// @param value The newest value.
  void push(const T& value);

  /// A value by its age.
  /// @param age Zero for the newest one.
  /// @return The value. The reference is valid until the next push().
  /// @pre `age` is less than `Size`.
  const T& at(std::size_t age) const;

 private:
  std::array<T, Size> values_{}; ///< Used in turn.
  std::size_t next_ = 0;         ///< Index in `values_` where the next one goes.
};

/// Keeps nothing.
/// @tparam T Type of the values.
template <class T> class History<T, 0> {};

} // namespace examples
