#pragma once
namespace f {

/// Outer size.
int size;
struct Value {};
void run(int);
void run(double);

namespace sub {
/// Closer: `size`, `Value` and `f::Value`.
int size;
struct Value {
  /// The closest `size`, `sub::size`, `f::size`.
  int size;
};
}

/// Finds `size`, `sub::size`, `run`, `run(int)` and run().
struct User {
  /// Hides the parameter: `size`, `length` and `User::size()`.
  void go(int size, int length);
  int length;
  void size();
};

struct Left { int same; int once; };
struct Right { int same; };
/// Not `same`, but `once` and `Left::same`.
struct Both : Left, Right {};

/// Two classes, one with a template: `Many`, `Many<int>` and `Many<char>`.
void many();
template <class T> struct Many { int primary; };
template <> struct Many<int> { int special; };

/// Constructor: `Make::Make`, `Make` and `Make(int)`.
struct Make {
  Make(int);
};

/// @ref get() const, `get()`.
struct Pair {
  int& get();
  int get() const;
};

} // namespace f
