#pragma once
namespace f {

/// Declared.
///
/// More.
/// @param x From the declaration.
int go(int x);
/// Defined.
/// @param x From the definition.
/// @return Something.
inline int go(int x) { return x; }

void later(int a, int b);
/// Only at the definition.
/// @param a First.
/// @param c Second.
inline void later(int a, int c) {}

/// The same.
void same();
/// The same.
inline void same() {}

struct A;
/// The definition.
struct A {
  void out(int n = 1);
  /// In the class.
  int get() const;
  static int count; ///< How many.
};
/// Outside.
/// @param m A number.
inline void A::out(int m) {}
/// Outside too.
/// @return It.
inline int A::get() const { return 1; }

/// Before a declaration.
struct B;
struct B {};

} // namespace f
