#pragma once
namespace f {
template <class S> struct Fn {};
struct A {
  // The names of properties that every object in JavaScript has.
  int toString() const;
  int valueOf;
  int constructor(int first, int second);
  operator Fn<void(int)>() const;
  operator decltype(1 + (2))() const;
  operator const int*&() noexcept;
  bool operator not() const;
  bool operator and(A) const;
  A& operator and_eq(A);
};
template <bool, class T, class U> struct Choice { using type = T; };
template <class T, bool Small = T::size < 8> struct Box;
template <class T, bool Small = Choice<true, T, int>::type::size < 8, class U = int> struct Bag;
template <class T> typename Choice<T::size < 3, int, long>::type pick(int a = T::size < 3, int b = 4 > 2);
template <class T> typename T::template In<int, 3>::type taken();
void on(void (*callback)(int) noexcept);
void (*made() noexcept)(int) noexcept;
typedef void Quiet(int) noexcept;
struct Bits {
  unsigned : 4, high : 4, low : 2;
  int x : 1, : 2, y : 3;
};
extern int const volatile status, control;
extern int const *const first, *const second, third;
auto load(int x) -> int try { return x; } catch (...) { return 0; }
}  // namespace f
