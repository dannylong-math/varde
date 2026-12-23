#pragma once
namespace f {
struct A {};
template <class T, class U> struct Pair {};
template <class T> concept Any = true;
constexpr int four = 4;
struct Bits {
  unsigned low : four, high : 4 = 2;
  int : 0;
  unsigned rest : 1 {1};
};
extern int a, *b, *const c, (&d)[2], (*e)(int, A);
inline const A x{}, y = A{}, z(x);
static int f1(int = 3), *f2(A);
extern Pair<int, A> p, q;
extern int A::*m1, A::*m2;
constexpr Any auto inferred = 1;
}  // namespace f
