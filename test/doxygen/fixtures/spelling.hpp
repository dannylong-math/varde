#pragma once
// Names, types and titles that Doxygen writes in an unusual way.

/** @defgroup spelled Box<T> and a -- b, *c* --- d */

namespace lib {

int shared(int x);

struct Spelled {
  constexpr operator bool() const;
  explicit constexpr operator int() const;
  int both() volatile const;

  /// @name Streams -- of `x`
  /// @{

  /// Writes.
  /// @ingroup spelled
  Spelled& operator<<(int);
  Spelled& operator>>(int);
  /// @}
};

/// Code.
///
/// @code
/// int a; /// doc
/// /** block */
/// @endcode
///
/// <pre>c &copy; x</pre>
void example();

} // namespace lib

using lib::shared;
namespace other { using lib::shared; }
