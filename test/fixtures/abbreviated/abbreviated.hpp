#pragma once
namespace f {
template <class T, class U> concept Same = __is_same(T, U);
template <class T> concept Any = true;
void plain(auto x, const auto& y);
[[nodiscard]] inline Any auto constrained(Any auto x, Same<int> auto*... rest) { return x; }
struct S {
  void member(Any auto x) const;
};
template <Any T> void both(T t, Any auto x);
template <Any auto Value, Same<int> auto Other = 1> struct Values {};
auto deduced(int x) { return x; }
decltype(auto) kept(int x) { return x; }
}  // namespace f
