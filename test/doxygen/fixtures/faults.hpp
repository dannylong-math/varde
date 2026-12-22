#pragma once
// Places where Doxygen 1.18.0 is wrong (SPEC.md sections 4.2 and 4.4).

namespace lib {

template <class T> concept Number = true;
template <Number T> void constrained(T value);

template <int N> struct Base {};
template <int N = 7> struct Derived : Base<N> {};

template <class T> struct Store {
  void primary_only();
};
template <> struct Store<int> {
  void special_only();
};

/// @name Family
/// About the family.
/// @{
/// About the first member.
void first();
/// @}

} // namespace lib
