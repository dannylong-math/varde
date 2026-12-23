#pragma once
namespace f {
template <class T> concept C = true;
struct A {
  template <class T> struct In { using type = T; };
  int (A::*call)() const noexcept = nullptr;
};
struct B { template <class T> static constexpr bool holds = true; };
void stop() [[clang::annotate_type("x")]];
int (*rows(int n))[3];
inline int marked [[maybe_unused]] = 1;
extern int *const first, second;
extern int ::f::A::*rooted;
template <class T> void through(int T::template In<T>::*member);
template <class T> constexpr bool small = T::size < 3;
template <class T> requires ::f::C<T> void global(T);
template <class T> requires T::template holds<T> void dependent(T);
typedef int Function(int count);
Function declared;
template <class... Bases> struct Many : Bases... {
  Many(int x) : Bases(x)... {}
};
struct Waiter {};
Waiter operator co_await(A a);
}  // namespace f
