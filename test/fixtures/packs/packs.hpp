#pragma once
namespace f {
template <class... Ts> struct Tuple {};
template <class T, class U> concept Same = __is_same(T, U);
template <class... Ts, int... Is>
void all(Tuple<Ts...> tuple, Ts&&... values, Tuple<Ts>*... pointers);
template <template <class...> class... Holders, Same<int>... Is>
int sizes(Holders<int>...) requires(Same<Is, int> && ...);
template <class First, class... Rest> auto last(First first, Rest... rest) noexcept((sizeof(Rest) + ... + 0) > 1);
}  // namespace f
