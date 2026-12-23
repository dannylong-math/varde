#pragma once
namespace f {

/// Base.
struct Base {
  /// Goes.
  void go();
};
/// Derived.
struct Derived : private Base {
  using Base::go;
};

} // namespace f
