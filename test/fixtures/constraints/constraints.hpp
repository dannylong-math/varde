#pragma once
namespace lib {
template <class T, class U> concept same = __is_same(T, U);
template <class T> concept number = same<T, int> || same<T, double>;
}  // namespace lib
namespace f {
template <class T> concept Model = requires(T t) { t.size(); };
template <Model M, lib::number Number = double, lib::same<int> I = int>
Number calc(const M& model, Number x, I i);
template <class T> requires Model<T> && (sizeof(T) > 1) int leading(T t);
template <class T> int trailing(T t) requires lib::number<T> { return 0; }
template <class T> requires requires(T t) { { t.size() } -> lib::same<int>; } || false
int expression(T t);
template <class T> int expression(T t) requires requires { typename T::type; } { return 1; }
template <class T> requires Model<T> struct Box {
  int only() const requires(sizeof(T) == 4);
  int only() const requires(sizeof(T) == 8);
};
// These three differ only in their constraints.
template <class T> void same_name(T);
template <Model T> void same_name(T);
template <lib::number T> void same_name(T);
}  // namespace f
