#pragma once
namespace f {
class Forward;
class Outer {
  int hidden;
  struct Deep;

 public:
  class Inner {
    friend class Outer;
    int x = 1;
  };
  static int shared;
  static inline const Inner* pointer = nullptr;
  mutable Inner inner{};
  Inner get(Inner other) const;
  void inlined() { hidden = 1; }

 protected:
  template <class T> struct Pair {
    T first;
    template <class U> U second(T t, U u);
  };
};
struct Outer::Deep {
  Inner inner;
};
inline Outer::Inner Outer::get(Inner other) const { return other; }
int Outer::shared = 0;
template <class T>
template <class U>
U Outer::Pair<T>::second(T t, U u) { return u; }
struct Last final {} last, *pointer_to_last;
}  // namespace f
