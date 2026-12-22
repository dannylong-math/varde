#pragma once
namespace f {
struct Item {};
template <class T, int N> T make(T from);
template <> Item make<Item, 2>(Item from);
template <> inline int make<int, 1>(int from) { return from; }
struct S {
  template <class T> void set(T value) {}
};
template <> void S::set(Item value);
template void S::set(int value);
}  // namespace f
