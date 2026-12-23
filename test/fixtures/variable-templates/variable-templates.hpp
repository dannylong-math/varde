#pragma once
namespace lib {
template <class T> concept number = true;
inline constexpr double exact = 8.3;
}  // namespace lib
namespace f {
struct Item {};
template <class T> struct Traits {
  static constexpr bool value = true;
};
template <lib::number Number = double> inline constexpr Number gas{lib::exact};
template <class T> requires lib::number<T> extern const T* later;
template <class T> constexpr bool is_item = Traits<T>::value;
template <> inline constexpr bool is_item<Item> = lib::exact > 1;
template <class T> constexpr bool is_item<Traits<T>> = false;
struct S {
  template <lib::number T, int N> static constexpr T values[N] = {lib::exact};
};
struct Late {};
template <> inline constexpr bool is_item<Late> = true;
// Using them must not add anything.
inline double used() { return gas<double> + gas<float> + S::values<double, 2>[0]; }
static_assert(!is_item<Traits<int>>);
}  // namespace f
