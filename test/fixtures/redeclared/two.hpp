#pragma once
#include "one.hpp"
namespace f {
struct A { int x; };
int go(int);
inline int count = 2;
template <class Other> Other get(Other other) { return other; }
}  // namespace f
