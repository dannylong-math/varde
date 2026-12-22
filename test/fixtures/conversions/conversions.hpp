#pragma once
namespace f {
template <class T> struct Box {};
struct A {
  operator int() const;
  explicit operator bool() const noexcept { return true; }
  operator const Box<A>&() const&;
  template <class T> operator T*();
};
template <class T, class U> struct Clock {};
using Local = Clock<int, int>;
struct Day {
  // Clang gives these two the same USR.
  operator Clock<int, char>() const;
  operator Local() const;
};
inline A::operator int() const { return 1; }
inline Day::operator Local() const { return {}; }
}  // namespace f
