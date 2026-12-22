#pragma once
namespace f {
template <class T> struct Box {};
struct A {
  operator int() const;
  explicit operator bool() const noexcept { return true; }
  operator const Box<A>&() const&;
  template <class T> operator T*();
};
inline A::operator int() const { return 1; }
}  // namespace f
