#pragma once
#include <type_traits>
namespace f {
struct A {};
struct B {};
template <class T> struct Box {
  struct In {};
};
template <> struct Box<char> {};
using Alias = Box<int>;
struct C : A, private virtual B {};
class D : A, protected virtual f::B, public Box<int> {};
struct E final : Alias, Box<char> {};
template <class Derived, class T> struct Crtp : Box<Derived>, T, Box<T>::In {};
struct F : Crtp<F, A>, std::true_type {};
template <class... Bases> struct Many : Bases... {};
}  // namespace f
