#pragma once
namespace f {

/// Documented.
void yes();
void no();
struct Empty { int x; };
struct Partly {
  /// Documented.
  int x;
  int y;
};
enum class Mode {
  a, ///< Documented.
  b
};
enum class Bare { c };

} // namespace f
