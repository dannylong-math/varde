#pragma once
namespace f {

struct A {
  /// Two views of one number.
  union {
    int whole; ///< As a whole.
    float real;
  };
  /// Its position.
  struct {
    int x;
  } point;
  /// Colours.
  enum { red, green };
};
enum { loose = 1, /** Named. */ other };

/// Uses `whole`, `A::real`, `A::red` and `loose`.
void go(A a);

/// A C struct.
typedef struct { int c; } Old;

} // namespace f
