#pragma once
namespace f {
constexpr int size = 16;
[[nodiscard]] int one();
[[nodiscard("why; {not}")]] [[deprecated, gnu::pure]] int two(int);
template <class T>
[[nodiscard]] constexpr T three([[maybe_unused]] T value);
__attribute__((noinline)) void four();
struct [[nodiscard]] alignas(size) Block {
  [[deprecated("old")]] int count = 0;
  alignas(size) int data[4];
};
enum class [[nodiscard]] Code { ok [[maybe_unused]], bad [[deprecated("x, y")]] = 2 };
using Old [[deprecated]] = int;
}  // namespace f
