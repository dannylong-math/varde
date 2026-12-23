#pragma once
namespace f {
inline constexpr int two = 2;
struct Item {};
template <class T> concept Any = true;
template <class T, int N> class Box {
 public:
  T value;
  void go();
};
template <class T> class Box<T*, two> {};
template <> class Box<Item, 1 + two> {
 public:
  Item other;
};
template <Any T> class Box<T, 7> {
  int limited;
};
template <class T> class Box<T, 7> {
  int free;
};
template <> void Box<int, 1>::go() {}
extern template class Box<char, 1>;
template class Box<char, 1>;
}  // namespace f
