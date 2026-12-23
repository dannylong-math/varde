#pragma once
namespace f {
struct P { int a; int b; };
auto [first, second] = P{1, 2};
int after();
}  // namespace f
