#pragma once
namespace f {

/// Before.
int before;

int after; ///< After.

/// With a NOLINT line.
// NOLINTNEXTLINE(some-check)
void nolint();

template <class T>
/// After the header.
struct Header {};

/// First.

/// Second.
int two_comments;

/// Leading.
int both; ///< Trailing.

using Alias = int; ///< An alias.

/// The first only.
int one, *other;

enum class Mode {
  on, ///< Is on.
  /// Is off.
  off,
  last ///< Without a comma.
}; ///< After the enum.

struct A {
  int x; ///< In a class.
  /// Before private.
private:
  int y;
}; ///< After the class.

void one_line() {} ///< After a body.

} // namespace f
