#pragma once
namespace f {
inline auto add = [](int a, int b) { return a + b; };
template <class F = decltype([](int q) { return q; })> void run(F f = {});
inline int outer() { struct Local { int z; }; auto l = [](int k) { return k; }; return l(1); }
}  // namespace f
