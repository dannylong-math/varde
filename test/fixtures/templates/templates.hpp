#pragma once
namespace f {
template <typename T, int N> struct Array {};
template <class T, class U = Array<T, 2>, int N = sizeof(T), bool Small = (N < 3)>
struct Many;
template <template <typename, int> class Holder, typename = Holder<int, 1>>
class Outer;
template <typename T> T first(const Array<T, 1>& a, Array<Array<T, 2>, 3> b);
template <auto Value, typename T, typename T::type Other> void values();
template <int N, bool Less = N < 3, class T = int> void less(Array<T, N> a);
}  // namespace f
